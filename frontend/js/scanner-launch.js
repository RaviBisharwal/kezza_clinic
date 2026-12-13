/* Photo assessment is paused. Older callers are routed to the status page. */
(function () {
  'use strict';
  window.openKezzaScanner = function () {
    window.location.assign('/face-scanner.html');
  };
})();
