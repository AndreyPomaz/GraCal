(function initCalcModule(globalObj) {
  const CalcModule = {
    clampGroupIndex(value) {
      return Math.max(0, Math.min(5, Math.round(value)));
    },
    parseCoreInputs(heightRaw, bustRaw, hipsRaw) {
      return {
        h: parseFloat(heightRaw) || 163,
        og: parseFloat(bustRaw) || 84,
        ob: parseFloat(hipsRaw) || 94
      };
    }
  };

  globalObj.AppModules = globalObj.AppModules || {};
  globalObj.AppModules.calc = { ...globalObj.AppModules.calc, ...CalcModule };
})(window);
