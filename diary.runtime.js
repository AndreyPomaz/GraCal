(function initDiaryRuntime() {
  if (!courseBlocksContainer) return;

  courseBlocksContainer.addEventListener('click', (e) => {
    const checkBlock = e.target.closest('[data-diary-action="check-block"]');
    if (checkBlock) {
      e.stopPropagation();
      const blockId = parseInt(checkBlock.dataset.blockid, 10);
      const block = window.courseBlocksData.find((b) => b.id === blockId);
      if (block) {
        const targetState = checkBlock.checked;
        block.lessons.forEach((_, idx) => {
          const key = `b${block.id}_l${idx}`;
          lessonsState[key] = targetState;
        });
        saveDiaryState();
        renderDiary();
      }
      return;
    }

    const lessonItem = e.target.closest('[data-diary-action="toggle-lesson"]');
    if (lessonItem) {
      const key = lessonItem.dataset.key;
      lessonsState[key] = !lessonsState[key];
      saveDiaryState();
      renderDiary();
      return;
    }

    const blockHeader = e.target.closest('[data-diary-action="toggle-block"]');
    if (blockHeader) {
      const blockId = parseInt(blockHeader.dataset.blockid, 10);
      const card = blockHeader.closest('.block-card');
      card.classList.toggle('collapsed');
      collapsedState[blockId] = card.classList.contains('collapsed');
      saveDiaryState();
    }
  });

  const debouncedDiaryRender = debounce(renderDiary, 140);
  bindEvent(searchDiaryInput, 'input', debouncedDiaryRender);

  if (diaryFilterAllBtn) diaryFilterAllBtn.addEventListener('click', () => setDiaryQuickFilter('all'));
  if (diaryFilterPendingBtn) diaryFilterPendingBtn.addEventListener('click', () => setDiaryQuickFilter('pending'));
  if (diaryFilterSoonBtn) diaryFilterSoonBtn.addEventListener('click', () => setDiaryQuickFilter('soon'));
  if (diaryFilterDoneBtn) diaryFilterDoneBtn.addEventListener('click', () => setDiaryQuickFilter('done'));

  bindEvent(document.getElementById('collapseAllBtn'), 'click', () => {
    window.courseBlocksData.forEach((b) => {
      collapsedState[b.id] = true;
    });
    saveDiaryState();
    renderDiary();
  });

  bindEvent(document.getElementById('expandAllBtn'), 'click', () => {
    window.courseBlocksData.forEach((b) => {
      collapsedState[b.id] = false;
    });
    saveDiaryState();
    renderDiary();
  });

  bindEvent(document.getElementById('resetDiaryBtn'), 'click', () => {
    if (confirm('Сбросить прогресс уроков?')) {
      lessonsState = {};
      collapsedState = {};
      saveDiaryState();
      renderDiary();
    }
  });
})();
