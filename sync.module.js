(function initSyncModule(globalObj) {
  const SyncModuleUtils = {
    isBackupFresh(lastBackupAt, maxAgeMs) {
      const ts = Number(lastBackupAt) || 0;
      return ts > 0 && (Date.now() - ts) < maxAgeMs;
    }
  };

  globalObj.AppModules = globalObj.AppModules || {};
  globalObj.AppModules.sync = { ...globalObj.AppModules.sync, ...SyncModuleUtils };
})(window);
