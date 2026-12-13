// Copyright (C) 2026 Atsora Solutions
//
// SPDX-License-Identifier: Apache-2.0

// Mocks of the scrap declaration, as the web service:
//  - `Scrap/At/Get?MachineId=<id>[&At=<iso>]`: the period to classify at a date/time.
//    No At: the current period, the latest cycles after the latest report.
//    Else the latest version of the scrap report that contains At, with its own range,
//    or the period after the previous report until the end of the last completed cycle.
//    A report covers (lower, upper]: a cycle is counted in the report that contains its end,
//    a cycle in progress is for the next report. `NextPeriod` is ignored, as by the web service.
//    With no operation at At (before the operation slot): the period between the operations,
//    in OperationSlot (no Operation) and ExtendedRange, with no part.
//  - `Scrap/ScrapSave/Post?MachineId=<id>` (POST body `{Range, ValidCount, Details?,
//    Reasons: [{Id, Number}], Id?}`): saves the report in memory. The dates of a report never
//    change: an update (`Id`) is a new report with the same range, which replaces the latest
//    version of the report on this range. A range with no completed cycle, an open range,
//    a changed range or an overlap with another report are refused.
//
// Scenario, per monitored machine: an operation slot started 6 hours ago (current),
// one cycle every 6 minutes, 2 parts per cycle, and an existing report on its first
// 2 hours. Machine 4 is not monitored (error, as the web service).

require('./_helpers');
require('./scenario');

(function (global) {
  var CYCLE_MINUTES = 6;
  var PARTS_PER_CYCLE = 2;

  // Same reasons as the mock of Scrap/Reasons
  var REASONS = {
    1: { Id: 1, Display: 'Tool wear', LongDisplay: 'Tool wear', Color: '#D32F2F', Category: 'Scrap', DetailsRequired: false },
    2: { Id: 2, Display: 'Dimension out', LongDisplay: 'Dimension out: can be re-machined', Description: 'can be re-machined', Color: '#FB8C00', Category: 'Fixable', DetailsRequired: false },
    3: { Id: 3, Display: 'Surface defect', LongDisplay: 'Surface defect', Code: 'SD', Color: '#7B1FA2', Category: 'Scrap', DetailsRequired: true },
    4: { Id: 4, Display: 'Metrology', LongDisplay: 'Metrology: set-up part sent to metrology before validation', Description: 'set-up part sent to metrology before validation', Color: '#1565C0', Category: 'Setup', DetailsRequired: false }
  };

  function pad (n) { return n < 10 ? '0' + n : '' + n; }
  function iso (d) {
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
      + 'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + 'Z';
  }
  function rangeString (lower, upper, bounds) {
    bounds = bounds || '(]';
    return bounds[0] + (lower ? iso(lower) : '') + ',' + (upper ? iso(upper) : '') + bounds[1];
  }
  // Parse "[a,b)" / "(a,b]" / "a;b"
  function parseRange (s) {
    if (!s) return null;
    var str = String(s).trim();
    var inner = str.replace(/^[\[(]/, '').replace(/[\])]$/, '');
    var parts = inner.indexOf(';') >= 0 ? inner.split(';') : inner.split(',');
    var lower = parts[0] ? new Date(parts[0]) : null;
    var upper = parts[1] ? new Date(parts[1]) : null;
    if ((lower && isNaN(lower)) || (upper && isNaN(upper))) return null;
    return { lower: lower, upper: upper };
  }
  // Round down to the minute, so that the scenario is stable between two requests
  function minute (d) { return new Date(Math.floor(d.getTime() / 60000) * 60000); }
  function sameRange (a, b) {
    return a.lower.getTime() === b.lower.getTime() && a.upper.getTime() === b.upper.getTime();
  }
  // Ranges (lower, upper]
  function overlaps (a, b) { return a.lower < b.upper && b.lower < a.upper; }

  // Per machine state: operation slot start and saved reports (lazy, relative to the first request)
  var machines = {};
  var nextReportId = 101;
  var nextRevisionId = 1001;

  function getMachine (machineId) {
    if (!machines[machineId]) {
      var now = minute(new Date());
      var slotLower = new Date(now.getTime() - 6 * 3600 * 1000);
      var reportUpper = new Date(slotLower.getTime() + 2 * 3600 * 1000);
      var nbCycles = Math.round((reportUpper - slotLower) / (CYCLE_MINUTES * 60000));
      machines[machineId] = {
        slotLower: slotLower,
        reports: [{
          Id: nextReportId++,
          lower: slotLower,
          upper: reportUpper,
          NbCycles: nbCycles,
          NbParts: nbCycles * PARTS_PER_CYCLE,
          NbValid: nbCycles * PARTS_PER_CYCLE - 6,
          NbSetup: 2,
          NbScrap: 3,
          NbFixable: 1,
          Reasons: [{ Id: 4, Number: 2 }, { Id: 1, Number: 2 }, { Id: 3, Number: 1 }, { Id: 2, Number: 1 }],
          replacedBy: null
        }]
      };
    }
    return machines[machineId];
  }

  function checkMachine (machineId) {
    var machine = (global.SCENARIO ? global.SCENARIO.MACHINES : []).find(function (m) { return m.id === machineId; });
    if (!machine || !machine.monitored) {
      return { __status: 400, body: MOCK.errorBody('No machine with the specified ID', 'WrongRequestParameter') };
    }
    return null;
  }

  function activeReports (state) {
    return state.reports.filter(function (r) { return !r.replacedBy; });
  }

  // Completed cycles whose end is in (lower, upper]: one every CYCLE_MINUTES from the slot start,
  // the cycle in progress (end after now) is not completed
  function cyclesIn (state, lower, upper) {
    var cycles = [];
    var period = CYCLE_MINUTES * 60000;
    var now = Date.now();
    for (var t = state.slotLower.getTime() + period; t <= upper.getTime() && t <= now; t += period) {
      if (lower.getTime() < t) {
        cycles.push({ begin: new Date(t - period), end: new Date(t) });
      }
    }
    return cycles;
  }

  function operationSlot (state) {
    return {
      Current: true,
      Display: 'OP1 - Housing',
      Range: rangeString(state.slotLower, null, '[)'),
      Operation: { Id: 13157, Display: 'OP1 - Housing' }
    };
  }

  function reasonsOf (report) {
    return report.Reasons
      .filter(function (r) { return REASONS[r.Id]; })
      .map(function (r) { return { Reason: REASONS[r.Id], Quantity: r.Number }; });
  }

  MOCK.respond('Scrap/At/Get', function (call) {
    var machineId = Number(call.params.MachineId);
    var error = checkMachine(machineId);
    if (error) return error;
    var state = getMachine(machineId);

    var now = new Date();
    var current = !call.params.At;
    var at = current ? now : new Date(call.params.At);
    if (isNaN(at)) {
      return { __status: 400, body: MOCK.errorBody('Invalid At', 'WrongRequestParameter') };
    }
    if (at < state.slotLower) {
      // No operation before the operation slot: the period with no operation, no part to declare
      var noOperationRange = rangeString(null, state.slotLower, '()');
      return {
        Current: false,
        At: iso(at),
        OperationSlot: { Current: false, Range: noOperationRange },
        Range: '',
        ExtendedRange: noOperationRange,
        FullCycleCount: 0,
        TotalCount: 0
      };
    }
    if (now < at) {
      at = now;
    }

    var reports = activeReports(state);
    var response = { Current: current, At: iso(at), OperationSlot: operationSlot(state) };

    // The latest version of the report that contains At (not for the current period)
    if (!current) {
      var matching = reports
        .filter(function (r) { return r.lower < at && at <= r.upper; })
        .sort(function (a, b) { return b.Id - a.Id; })[0];
      if (matching) {
        response.Current = false;
        response.Range = rangeString(matching.lower, matching.upper);
        response.ExtendedRange = response.Range;
        response.FullCycleCount = matching.NbCycles;
        response.TotalCount = matching.NbParts;
        response.ValidCount = matching.NbValid;
        response.SetupCount = matching.NbSetup;
        response.ScrapCount = matching.NbScrap;
        response.FixableCount = matching.NbFixable;
        response.UnclassifiedCount = matching.NbParts - matching.NbValid - matching.NbSetup - matching.NbScrap - matching.NbFixable;
        response.ScrapReport = { Id: matching.Id, Reasons: reasonsOf(matching) };
        return response;
      }
    }

    // New report: from the end of the previous report, until the next report (not for the current period) or now
    var lower = state.slotLower;
    reports.forEach(function (r) {
      if (r.upper <= at && lower < r.upper) lower = r.upper;
    });
    var limit = now;
    var after = null;
    if (!current) {
      reports.forEach(function (r) {
        if (at <= r.lower && (!after || r.lower < after.lower)) after = r;
      });
      if (after && after.lower < limit) limit = after.lower;
    }
    response.Current = !after;
    var cycles = cyclesIn(state, lower, limit);
    if (cycles.length === 0) {
      response.Range = '';
      // Open when the end of the previous report is not before now
      response.ExtendedRange = lower < limit ? rangeString(lower, limit) : rangeString(lower, null, '()');
      response.FullCycleCount = 0;
      response.TotalCount = 0;
      return response;
    }
    var lastEnd = cycles[cycles.length - 1].end;
    response.ExtendedRange = rangeString(lower, lastEnd);
    response.Range = rangeString(cycles[0].begin, lastEnd, '[]');
    response.FullCycleCount = cycles.length;
    response.TotalCount = cycles.length * PARTS_PER_CYCLE;
    response.UnclassifiedCount = response.TotalCount;
    return response;
  }, { delay: 300 });

  MOCK.respond('Scrap/ScrapSave/Post', function (call) {
    var machineId = Number(call.params.MachineId);
    var error = checkMachine(machineId);
    if (error) return error;
    var state = getMachine(machineId);

    var range = parseRange(call.params.Range);
    if (!range || !range.lower || !range.upper) {
      return { __status: 400, body: MOCK.errorBody('The range of a scrap report must be bounded', 'WrongRequestParameter') };
    }
    if (range.lower < state.slotLower) {
      return { __status: 400, body: MOCK.errorBody('Scrap report not included in a single operation slot', 'WrongRequestParameter') };
    }

    // An update is a new report with the same range, which replaces the latest version on this range
    var active = activeReports(state).filter(function (r) { return overlaps(r, range); });
    var updated = null;
    var displayedId = Number(call.params.Id);
    if (displayedId) {
      var displayed = state.reports.find(function (r) { return r.Id === displayedId; });
      if (!displayed) {
        return { __status: 400, body: MOCK.errorBody('Unknown scrap report ' + displayedId, 'WrongRequestParameter') };
      }
      if (!sameRange(displayed, range)) {
        return { __status: 400, body: MOCK.errorBody('The range of a scrap report can\'t be changed', 'WrongRequestParameter') };
      }
      updated = active
        .filter(function (r) { return sameRange(r, range); })
        .sort(function (a, b) { return b.Id - a.Id; })[0] || displayed;
    }
    var overlapping = active.find(function (r) { return !updated || !sameRange(r, range); });
    if (overlapping) {
      return { __status: 400, body: MOCK.errorBody('The scrap report overlaps another scrap report', 'WrongRequestParameter') };
    }

    var cycles = cyclesIn(state, range.lower, range.upper);
    if (cycles.length === 0) {
      return { __status: 400, body: MOCK.errorBody('No completed cycle in the period of the scrap report', 'WrongRequestParameter') };
    }

    var reasons = (call.params.Reasons || []).map(function (r) {
      return { Id: Number(r.Id), Number: Number(r.Number) || 0 };
    });
    var unknown = reasons.find(function (r) { return !REASONS[r.Id]; });
    if (unknown) {
      return { __status: 400, body: MOCK.errorBody('Unknown non conformance reason ' + unknown.Id, 'WrongRequestParameter') };
    }

    // As the web service: the cycles and the parts of the range,
    // scrap = reasons of category Scrap, fixable = reasons of category Fixable (+ FixableCount),
    // set-up = reasons of category Setup (+ SetupCount)
    var nbScrap = 0;
    var nbFixable = Number(call.params.FixableCount) || 0;
    var nbSetup = Number(call.params.SetupCount) || 0;
    reasons.forEach(function (r) {
      if (REASONS[r.Id].Category === 'Fixable') nbFixable += r.Number;
      else if (REASONS[r.Id].Category === 'Setup') nbSetup += r.Number;
      else nbScrap += r.Number;
    });
    var report = {
      Id: nextReportId++,
      lower: range.lower,
      upper: range.upper,
      NbCycles: cycles.length,
      NbParts: cycles.length * PARTS_PER_CYCLE,
      NbValid: Number(call.params.ValidCount) || 0,
      NbSetup: nbSetup,
      NbScrap: nbScrap,
      NbFixable: nbFixable,
      Details: call.params.Details,
      Reasons: reasons,
      replacedBy: null
    };
    if (updated) {
      updated.replacedBy = report.Id;
    }
    state.reports.push(report);
    // For the mock of Scrap/CurrentShift
    MOCK.declaredScrap = MOCK.declaredScrap || {};
    MOCK.declaredScrap[machineId] = (MOCK.declaredScrap[machineId] || 0) + nbScrap - (updated ? updated.NbScrap : 0);
    return { Revision: { Id: nextRevisionId++ } };
  }, { delay: 300, method: 'post' });
})(typeof window !== 'undefined' ? window : globalThis);
