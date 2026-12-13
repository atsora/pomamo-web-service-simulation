// Copyright (C) 2026 Atsora Solutions
//
// SPDX-License-Identifier: Apache-2.0

// Mock for `Scrap/CurrentShift?MachineId=<machineId>`: scrap counters of the
// current shift (sum of the operation slot counters of the current day and shift).
// The scrap parts declared with the mock of ScrapSave (ScrapAt.js) are added.
// Machine 4 (non-monitored) has no shift: the day counters are returned.

require('./_helpers');

MOCK.respond('Scrap/CurrentShift', function (call) {
  var machineId = Number(call.params.MachineId);
  if (!machineId) {
    return { __status: 400, body: MOCK.errorBody('MachineId required') };
  }
  var response = {
    DateTime: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Day: new Date().toISOString().substring(0, 10),
    ReportedCycleCount: 40 * machineId,
    ReportedCount: 80 * machineId,
    ValidCount: 80 * machineId - 7 * machineId,
    SetupCount: 2 * machineId,
    ScrapCount: 4 * machineId + ((MOCK.declaredScrap || {})[machineId] || 0),
    FixableCount: machineId
  };
  if (machineId !== 4) {
    response.Shift = { Id: 1, Display: 'Morning', Color: '#FFC107' };
  }
  return response;
}, { delay: 200 });
