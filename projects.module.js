(function initProjectsModule(globalObj) {
  const ProjectsModuleUtils = {
    formatTimelineTs(ts) {
      if (!Number.isFinite(Number(ts))) return '-';
      return new Date(Number(ts)).toLocaleString('ru-RU', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    }
  };

  globalObj.AppModules = globalObj.AppModules || {};
  globalObj.AppModules.projects = { ...globalObj.AppModules.projects, ...ProjectsModuleUtils };
})(window);
