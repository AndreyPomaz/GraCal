(function initPantsModule(globalObj) {
  const PantsModuleUtils = {
    isOutsideRange(value, min, max) {
      return Number(value) < min || Number(value) > max;
    }
  };

  globalObj.AppModules = globalObj.AppModules || {};
  globalObj.AppModules.pants = { ...globalObj.AppModules.pants, ...PantsModuleUtils };
})(window);
