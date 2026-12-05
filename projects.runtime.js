(function initProjectsRuntime() {
  if (!projectsListContainer) return;

  if (projectsStatusFilter) {
    projectsStatusFilter.addEventListener('change', () => {
      ProjectsModule.render();
    });
  }

  if (restoreDeletedProjectBtn) {
    restoreDeletedProjectBtn.addEventListener('click', () => {
      ProjectsModule.restoreLastDeleted();
    });
  }

  projectsListContainer.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-proj-action]');
    if (!actionEl) return;

    const action = actionEl.dataset.projAction;
    const pIdx = parseInt(actionEl.dataset.pidx, 10);
    const aIdx = parseInt(actionEl.dataset.aidx, 10);
    const imgIdx = parseInt(actionEl.dataset.imgidx, 10);
    const sIdx = parseInt(actionEl.dataset.sidx, 10);

    if (action === 'trigger-file') {
      isFilePickerOpen = true;
      lastLocalWriteTime = Date.now();
      const input = document.getElementById(actionEl.dataset.target);
      if (input) input.click();
    } else if (action === 'toggle-body') {
      projectsState[pIdx].isOpen = !projectsState[pIdx].isOpen;
      const el = document.getElementById(`projBody_${pIdx}`);
      const btn = document.getElementById(`toggleBtn_${pIdx}`);
      if (el) {
        el.classList.toggle('is-open', projectsState[pIdx].isOpen);
        el.classList.toggle('is-closed', !projectsState[pIdx].isOpen);
      }
      if (btn) btn.textContent = projectsState[pIdx].isOpen ? '▲ Свернуть' : '▼ Развернуть';
      saveProjectsState(false);
    } else if (action === 'add-attempt') {
      if (!projectsState[pIdx].attempts) projectsState[pIdx].attempts = [];
      projectsState[pIdx].attempts.push({ text: '', status: 'work', photos: [], preCutChecklist: createDefaultPreCutChecklist() });
      pushProjectTimelineEvent(projectsState[pIdx], `Добавлена попытка №${projectsState[pIdx].attempts.length}.`, 'attempt');
      saveProjectsState(true);
      ProjectsModule.updateSingleDOMBatched(pIdx);
    } else if (action === 'delete-attempt') {
      if (confirm(`Удалить попытку №${aIdx + 1}?`)) {
        projectsState[pIdx].attempts.splice(aIdx, 1);
        pushProjectTimelineEvent(projectsState[pIdx], `Удалена попытка №${aIdx + 1}.`, 'attempt');
        saveProjectsState(true);
        ProjectsModule.updateSingleDOMBatched(pIdx);
      }
    } else if (action === 'delete-photo') {
      if (confirm('Удалить это изображение?')) {
        projectsState[pIdx].attempts[aIdx].photos.splice(imgIdx, 1);
        pushProjectTimelineEvent(projectsState[pIdx], `Удалено фото в попытке №${aIdx + 1}.`, 'photo');
        saveProjectsState(true);
        ProjectsModule.updateSingleDOMBatched(pIdx);
      }
    } else if (action === 'add-solution') {
      const defectEl = document.getElementById(`solutionDefect_${pIdx}`);
      const correctionEl = document.getElementById(`solutionCorrection_${pIdx}`);
      const resultEl = document.getElementById(`solutionResult_${pIdx}`);
      const defect = defectEl ? defectEl.value.trim() : '';
      const correction = correctionEl ? correctionEl.value.trim() : '';
      const result = resultEl ? resultEl.value.trim() : '';

      if (!defect && !correction && !result) {
        showToast('Заполните хотя бы одно поле записи');
        return;
      }

      ensureProjectEnhancements(projectsState[pIdx]);
      projectsState[pIdx].solutions.unshift({ defect, correction, result, at: Date.now() });
      if (projectsState[pIdx].solutions.length > PROJECT_SOLUTIONS_LIMIT) {
        projectsState[pIdx].solutions.length = PROJECT_SOLUTIONS_LIMIT;
      }
      pushProjectTimelineEvent(projectsState[pIdx], 'Добавлена запись в справочник решений.', 'knowledge');
      saveProjectsState(true);
      ProjectsModule.updateSingleDOMBatched(pIdx);
    } else if (action === 'delete-solution') {
      ensureProjectEnhancements(projectsState[pIdx]);
      if (!Number.isInteger(sIdx) || sIdx < 0 || sIdx >= projectsState[pIdx].solutions.length) return;
      projectsState[pIdx].solutions.splice(sIdx, 1);
      pushProjectTimelineEvent(projectsState[pIdx], 'Удалена запись из справочника решений.', 'knowledge');
      saveProjectsState(true);
      ProjectsModule.updateSingleDOMBatched(pIdx);
    } else if (action === 'open-photo') {
      PhotoModule.open(pIdx, aIdx, imgIdx);
    } else if (action === 'show-more-photos') {
      const attempt = projectsState[pIdx] && projectsState[pIdx].attempts && projectsState[pIdx].attempts[aIdx];
      const photos = (attempt && attempt.photos) || [];
      const nextOffset = Number(actionEl.dataset.nextOffset || 0);
      if (!photos.length || nextOffset >= photos.length) {
        actionEl.remove();
        return;
      }

      const attemptCard = actionEl.closest('.attempt-card');
      const gridEl = attemptCard ? attemptCard.querySelector('.photo-preview-grid') : null;
      if (!gridEl) return;

      const endOffset = Math.min(photos.length, nextOffset + PHOTO_PREVIEW_CHUNK);
      const nextChunkHtml = photos.slice(nextOffset, endOffset)
        .map((img, localIdx) => buildPhotoThumbHtml(img, pIdx, aIdx, nextOffset + localIdx))
        .join('');

      gridEl.insertAdjacentHTML('beforeend', nextChunkHtml);

      if (endOffset >= photos.length) {
        actionEl.remove();
      } else {
        actionEl.dataset.nextOffset = String(endOffset);
        actionEl.textContent = `Показать еще (${photos.length - endOffset})`;
      }
    } else if (action === 'print-proj') {
      printProjectPDF(pIdx);
    } else if (action === 'compare-attempts') {
      openAttemptCompareModal(pIdx);
    } else if (action === 'move-up' || action === 'move-down') {
      const dir = action === 'move-up' ? -1 : 1;
      const target = pIdx + dir;
      if (target < 0 || target >= projectsState.length) return;
      const temp = projectsState[pIdx];
      projectsState[pIdx] = projectsState[target];
      projectsState[target] = temp;
      saveProjectsState(true);
      ProjectsModule.renderBatched();
    } else if (action === 'delete-proj') {
      if (confirm(`Удалить проект «${projectsState[pIdx].name}» со всеми попытками?`)) {
        ProjectsModule.softDeleteByIndex(pIdx);
      }
    }
  });

  projectsListContainer.addEventListener('input', (e) => {
    const inputType = e.target.dataset.projInput;
    if (!inputType) return;
    const pIdx = parseInt(e.target.dataset.pidx, 10);
    if (inputType === 'proj-name') {
      projectsState[pIdx].name = e.target.value;
      saveProjectsStateDebounced();
    } else if (inputType === 'att-text') {
      const aIdx = parseInt(e.target.dataset.aidx, 10);
      projectsState[pIdx].attempts[aIdx].text = e.target.value;
      saveProjectsStateDebounced();
    }
  });

  projectsListContainer.addEventListener('change', async (e) => {
    if (e.target.dataset.projCheck === 'precut') {
      const pIdx = parseInt(e.target.dataset.pidx, 10);
      const aIdx = parseInt(e.target.dataset.aidx, 10);
      const checkIdx = parseInt(e.target.dataset.checkidx, 10);
      const attempt = projectsState[pIdx] && projectsState[pIdx].attempts ? projectsState[pIdx].attempts[aIdx] : null;
      if (!attempt) return;
      ensureAttemptChecklist(attempt);
      attempt.preCutChecklist[checkIdx] = !!e.target.checked;
      if (attempt.preCutChecklist.every(Boolean)) {
        pushProjectTimelineEvent(projectsState[pIdx], `Попытка №${aIdx + 1}: чек «Перед раскроем» закрыт.`, 'check');
      }
      saveProjectsStateDebounced();
      ProjectsModule.updateSingleDOMBatched(pIdx);
      return;
    }

    const changeType = e.target.dataset.projChange;
    if (changeType) {
      const pIdx = parseInt(e.target.dataset.pidx, 10);
      if (changeType === 'proj-emoji') {
        projectsState[pIdx].emoji = e.target.value;
        saveProjectsState(false);
      } else if (changeType === 'proj-status') {
        if (e.target.value === 'done' && !isProjectReadyForDone(projectsState[pIdx])) {
          alert('Перед статусом «Готово» отметьте чеклист «Перед раскроем» во всех попытках.');
          e.target.value = projectsState[pIdx].status || 'active';
          return;
        }
        const prevStatus = projectsState[pIdx].status || 'active';
        projectsState[pIdx].status = e.target.value;
        pushProjectTimelineEvent(projectsState[pIdx], `Статус проекта: ${prevStatus} -> ${e.target.value}.`, 'status');
        saveProjectsState(true);
        ProjectsModule.updateSingleDOMBatched(pIdx);
      } else if (changeType === 'att-status') {
        const aIdx = parseInt(e.target.dataset.aidx, 10);
        const prevStatus = projectsState[pIdx].attempts[aIdx].status || 'work';
        projectsState[pIdx].attempts[aIdx].status = e.target.value;
        pushProjectTimelineEvent(projectsState[pIdx], `Попытка №${aIdx + 1}: ${prevStatus} -> ${e.target.value}.`, 'status');
        saveProjectsState(true);
        ProjectsModule.updateSingleDOMBatched(pIdx);
      }
      return;
    }

    if (e.target.dataset.projFile === 'upload') {
      const pIdx = parseInt(e.target.dataset.pidx, 10);
      const aIdx = parseInt(e.target.dataset.aidx, 10);
      await ProjectsModule.handlePhotoUpload(e.target.files, pIdx, aIdx, e.target);
    }
  });

  const addProjectBtn = document.getElementById('addProjectBtn');
  if (addProjectBtn) {
    addProjectBtn.addEventListener('click', () => {
      const selectedTemplate = projectTemplateSelect ? projectTemplateSelect.value : 'default';
      const nextProject = createProjectFromTemplate(selectedTemplate);
      projectsState.push(nextProject);
      pushProjectTimelineEvent(nextProject, 'Проект добавлен в список.', 'create');
      ProjectsModule.saveState(true);
      ProjectsModule.render();
      showToast(`Папка проекта создана (${nextProject.name})`);
    });
  }

  if (attemptCompareSelectA) attemptCompareSelectA.addEventListener('change', renderAttemptCompareView);
  if (attemptCompareSelectB) attemptCompareSelectB.addEventListener('change', renderAttemptCompareView);
  if (closeAttemptCompareBtn) closeAttemptCompareBtn.addEventListener('click', closeAttemptCompareModal);
  if (attemptCompareBody) {
    attemptCompareBody.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-compare-action]');
      if (!actionEl || actionEl.dataset.compareAction !== 'open-photo') return;
      if (activeCompareProjectIdx === null) return;

      const aIdx = parseInt(actionEl.dataset.attemptIdx, 10);
      const project = projectsState[activeCompareProjectIdx];
      const attempt = project && project.attempts ? project.attempts[aIdx] : null;
      const hasPhoto = attempt && Array.isArray(attempt.photos) && attempt.photos.length > 0;
      if (!hasPhoto) {
        showToast('В выбранной попытке нет фото');
        return;
      }

      const projectIdx = activeCompareProjectIdx;
      closeAttemptCompareModal();
      PhotoModule.open(projectIdx, aIdx, 0);
    });
  }

  if (attemptCompareModal) {
    attemptCompareModal.addEventListener('click', (e) => {
      if (e.target === attemptCompareModal) closeAttemptCompareModal();
    });
  }
})();
