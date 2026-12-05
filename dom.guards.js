(function initDomGuards(globalObj) {
  const AppDom = {
    byId(id) {
      return document.getElementById(id);
    },

    on(el, eventName, handler, options) {
      if (!el || typeof el.addEventListener !== 'function') return false;
      el.addEventListener(eventName, handler, options);
      return true;
    },

    text(el, value) {
      if (!el) return false;
      el.textContent = value;
      return true;
    },

    html(el, value) {
      if (!el) return false;
      el.innerHTML = value;
      return true;
    },

    classToggle(el, className, force) {
      if (!el || !el.classList) return false;
      el.classList.toggle(className, force);
      return true;
    }
  };

  globalObj.AppDom = AppDom;
})(window);
