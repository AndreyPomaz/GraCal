(function initCalcRuntime() {
  bindEvent(viewCardsBtn, 'click', () => {
    viewCardsBtn.classList.add('active');
    viewTableBtn.classList.remove('active');
    measureCardsContainer.style.display = 'flex';
    measureTableContainer.style.display = 'none';
  });

  bindEvent(viewTableBtn, 'click', () => {
    viewTableBtn.classList.add('active');
    viewCardsBtn.classList.remove('active');
    measureCardsContainer.style.display = 'none';
    measureTableContainer.style.display = 'block';
  });

  [heightInput, bustInput, hipsInput].forEach((inp) => {
    bindEvent(inp, 'input', () => {
      lastLocalWriteTime = Date.now();
      calculate(false);
    });
  });

  const debouncedCalcSearchRender = debounce(() => calculate(true), 120);
  bindEvent(searchInput, 'input', debouncedCalcSearchRender);

  bindEvent(document.getElementById('resetBtn'), 'click', () => {
    lastLocalWriteTime = Date.now();
    heightInput.value = 163;
    bustInput.value = 84;
    hipsInput.value = 94;
    searchInput.value = '';
    calculate(false);
    showToast('Сброшено на 163-84-94');
  });

  bindEvent(document.getElementById('copyBtn'), 'click', () => {
    navigator.clipboard.writeText(getCalculationTextString()).then(() => {
      showToast('Все 23 мерки скопированы!');
    }).catch(() => {
      showToast('Ошибка копирования');
    });
  });

  if (shareCalcBtn) {
    shareCalcBtn.addEventListener('click', async () => {
      const textData = getCalculationTextString();
      if (navigator.share) {
        try {
          await navigator.share({
            title: 'ALËNA GRASS — Расчет мерок',
            text: textData
          });
          return;
        } catch (err) {
          if (err.name !== 'AbortError') console.warn('Share error:', err);
        }
      }
      navigator.clipboard.writeText(textData).then(() => {
        showToast('Скопировано в буфер');
      });
    });
  }

  bindEvent(document.getElementById('printCalcBtn'), 'click', () => {
    printCalculationSheet(null, getCalculationSnapshot());
  });

  if (savedCalcsList) {
    savedCalcsList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-saved-action]');
      if (!btn) return;
      const action = btn.dataset.savedAction;
      const idx = parseInt(btn.dataset.index, 10);
      const item = savedCalcsState[idx];
      if (!item) return;

      if (action === 'load') {
        lastLocalWriteTime = Date.now();
        heightInput.value = item.h;
        bustInput.value = item.og;
        hipsInput.value = item.ob;
        calculate(false);
        showToast(`Расчет «${item.name}» загружен!`);
        heightInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (action === 'print') {
        printCalculationSheet(item.name, item);
      } else if (action === 'copy') {
        let text = `ALËNA GRASS РАСЧЕТ: ${item.name}\nПараметры: Рост ${item.h} см, ОГ ${item.og} см, ОБ ${item.ob} см (${item.fullnessGroup}-я гр.)\n\n`;
        if (item.results) item.results.forEach((r) => { text += `${r.code} (${r.name}): ${r.val} см\n`; });
        navigator.clipboard.writeText(text).then(() => showToast(`Мерки «${item.name}» скопированы!`));
      } else if (action === 'delete') {
        if (confirm(`Удалить сохраненный расчет «${item.name}»?`)) {
          savedCalcsState.splice(idx, 1);
          saveSavedCalcsState();
          renderSavedCalcs();
          showToast('Расчет удален');
        }
      }
    });
  }

  bindEvent(openSaveModalBtn, 'click', () => {
    savePreviewParams.textContent = `${heightInput.value || 163}-${bustInput.value || 84}-${hipsInput.value || 94}`;
    calcNameInput.value = '';
    saveCalcModal.style.display = 'flex';
    setTimeout(() => calcNameInput.focus(), 50);
  });

  bindEvent(closeSaveModalBtn, 'click', () => { saveCalcModal.style.display = 'none'; });
  bindEvent(cancelSaveCalcBtn, 'click', () => { saveCalcModal.style.display = 'none'; });
  bindEvent(saveCalcModal, 'click', (e) => { if (e.target === saveCalcModal) saveCalcModal.style.display = 'none'; });

  bindEvent(confirmSaveCalcBtn, 'click', () => {
    const name = calcNameInput.value.trim() || `Расчет от ${new Date().toLocaleDateString('ru-RU')}`;
    const snap = getCalculationSnapshot();
    savedCalcsState.unshift({ id: `calc_${Date.now()}`, name, createdAt: new Date().toISOString(), ...snap });
    saveSavedCalcsState();
    renderSavedCalcs();
    saveCalcModal.style.display = 'none';
    showToast(`Расчет «${name}» сохранен!`);
  });
})();
