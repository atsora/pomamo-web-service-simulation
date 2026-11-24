// Copyright (C) 2009-2023 Lemoine Automation Technologies
// Copyright (C) 2023-2026 Atsora Solutions
//
// SPDX-License-Identifier: Apache-2.0

// Mock for `Scrap/Reasons?MachineId=<machineId>`: the non conformance reasons
// that can be used to declare scrap, sorted by display priority.
// Category: Scrap (the part is scrapped), Fixable (the part can be fixed) or Setup
// (set-up part, for example sent to metrology before the validation of the set-up).

require('./_helpers');

MOCK.respond('Scrap/Reasons', function (call) {
  if (!call.params.MachineId) {
    return { __status: 400, body: MOCK.errorBody('MachineId required') };
  }
  return {
    Reasons: [
      { Id: 1, Display: 'Tool wear', LongDisplay: 'Tool wear', Color: '#D32F2F', Category: 'Scrap', DetailsRequired: false },
      { Id: 2, Display: 'Dimension out', LongDisplay: 'Dimension out: can be re-machined', Description: 'can be re-machined', Color: '#FB8C00', Category: 'Fixable', DetailsRequired: false },
      { Id: 3, Display: 'Surface defect', LongDisplay: 'Surface defect', Code: 'SD', Color: '#7B1FA2', Category: 'Scrap', DetailsRequired: true },
      { Id: 4, Display: 'Metrology', LongDisplay: 'Metrology: set-up part sent to metrology before validation', Description: 'set-up part sent to metrology before validation', Color: '#1565C0', Category: 'Setup', DetailsRequired: false }
    ]
  };
}, { delay: 300 });
