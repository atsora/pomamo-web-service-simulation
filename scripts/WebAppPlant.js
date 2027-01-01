// Copyright (C) 2026 Atsora Solutions
//
// SPDX-License-Identifier: Apache-2.0

// Mocks for `WebApp/PlantStatus` and `WebApp/PlantUpload` (publication of the drawing of the
// plant page): nothing is written.

require('./_helpers');

(function () {
  MOCK.respond('PlantStatus', function () {
    return { Available: true, Exists: true };
  });
  MOCK.respond('PlantUpload', function () {
    return { Backup: 'plant-20260101120000000.svg' };
  }, { method: 'post' });
})();
