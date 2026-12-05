(function initDiaryModule(globalObj) {
  const DiaryModuleUtils = {
    getWeekStartTs(sourceDate = new Date()) {
      const date = new Date(sourceDate);
      date.setHours(0, 0, 0, 0);
      const day = date.getDay();
      const diff = day === 0 ? -6 : (1 - day);
      date.setDate(date.getDate() + diff);
      return date.getTime();
    },
    clampWeeklyGoal(value) {
      return Math.max(1, Math.min(60, Math.round(Number(value) || 6)));
    }
  };

  globalObj.AppModules = globalObj.AppModules || {};
  globalObj.AppModules.diary = { ...globalObj.AppModules.diary, ...DiaryModuleUtils };
})(window);
