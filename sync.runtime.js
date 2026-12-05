(function initSyncRuntime() {
  bindEvent(syncBadge, 'click', SyncModule.openSettingsModal);
  bindEvent(syncBadge, 'keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      SyncModule.openSettingsModal();
    }
  });

  bindEvent(closeSyncSettingsBtn, 'click', () => {
    if (syncSettingsModal) syncSettingsModal.style.display = 'none';
  });

  bindEvent(syncSettingsModal, 'click', (e) => {
    if (e.target === syncSettingsModal) syncSettingsModal.style.display = 'none';
  });

  bindEvent(modalForcePullBtn, 'click', () => SyncModule.pull(true));
  bindEvent(modalForcePushBtn, 'click', async () => {
    await SyncModule.push(true, true);
    showToast('Отправлено в облако!');
  });

  if (modalConflictUseCloudBtn) {
    modalConflictUseCloudBtn.addEventListener('click', async () => {
      if (dirtyBranches.size > 0 && !confirm('Локальные несинхронизированные изменения будут перезаписаны облачной версией. Продолжить?')) return;
      await SyncModule.pull(true);
    });
  }

  if (modalConflictKeepLocalBtn) {
    modalConflictKeepLocalBtn.addEventListener('click', async () => {
      if (!confirm('Локальные данные будут отправлены в облако и перезапишут облачную версию. Продолжить?')) return;
      await SyncModule.push(true, true);
      showToast('Локальная версия отправлена в облако');
    });
  }

  if (exportZipBtn) {
    exportZipBtn.addEventListener('click', async () => {
      if (!window.JSZip) {
        alert('Библиотека JSZip не загружена');
        return;
      }
      showToast('Формирование ZIP архива...');
      const zip = new JSZip();
      const payload = {
        app: 'ALENA_GRASS',
        stateVersion: APP_STATE_VERSION,
        updatedAt: Date.now(),
        calc: { h: heightInput.value, og: bustInput.value, ob: hipsInput.value },
        lessonsState,
        collapsedState,
        savedCalcsState,
        projectsState,
        pantsState
      };

      zip.file('data.json', JSON.stringify(payload, null, 2));

      const imgFolder = zip.folder('photos');
      projectsState.forEach((proj, pIdx) => {
        const projFolderName = `${pIdx + 1}_${(proj.name || 'project').replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_')}`;
        const pFolder = imgFolder.folder(projFolderName);
        (proj.attempts || []).forEach((att, aIdx) => {
          (att.photos || []).forEach((imgEntry, imgIdx) => {
            const imgDataUrl = getPhotoFullSrc(imgEntry);
            if (imgDataUrl && imgDataUrl.includes('base64,')) {
              const base64Data = imgDataUrl.split('base64,')[1];
              const ext = imgDataUrl.includes('image/webp') ? 'webp' : 'jpg';
              pFolder.file(`attempt_${aIdx + 1}_photo_${imgIdx + 1}.${ext}`, base64Data, { base64: true });
            }
          });
        });
      });

      try {
        const content = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(content);
        const a = document.createElement('a');
        a.href = url;
        a.download = `alena_grass_archive_${new Date().toISOString().slice(0, 10)}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        markBackupCreated('zip');
        showToast('ZIP архив успешно создан!');
      } catch (err) {
        alert(`Ошибка создания ZIP: ${err.message}`);
      }
    });
  }

  bindEvent(exportBackupFileBtn, 'click', () => {
    const payload = {
      app: 'ALENA_GRASS',
      stateVersion: APP_STATE_VERSION,
      updatedAt: Date.now(),
      calc: { h: heightInput.value, og: bustInput.value, ob: hipsInput.value },
      lessonsState,
      collapsedState,
      savedCalcsState,
      projectsState,
      pantsState
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alena_grass_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    markBackupCreated('json');
    showToast('Резервная копия сохранена!');
  });

  bindEvent(importBackupFileBtn, 'click', () => {
    if (modalBackupFileInput) modalBackupFileInput.click();
  });

  bindEvent(modalBackupFileInput, 'change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.name.endsWith('.zip')) {
      if (!window.JSZip) { alert('JSZip не загружен'); return; }
      showToast('Чтение ZIP архива...');
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const zip = new JSZip();
          const zipContent = await zip.loadAsync(event.target.result);
          if (zipContent.files['data.json']) {
            const jsonStr = await zipContent.files['data.json'].async('text');
            const imported = JSON.parse(jsonStr);
            const selectedBranches = getSelectedImportBranches();
            if (selectedBranches.size === 0) {
              alert('Выберите хотя бы одну ветку для импорта.');
              return;
            }
            const preview = confirmImportWithPreview(imported, selectedBranches);
            if (!preview.ok) {
              if (!preview.cancelled) alert(preview.error);
              return;
            }
            const result = SyncModule.applyImported(imported, selectedBranches);
            if (result.ok) {
              showToast(result.warnings.length ? `ZIP восстановлен с предупреждениями (${result.warnings.length})` : 'ZIP архив успешно восстановлен!');
              syncSettingsModal.style.display = 'none';
            } else {
              alert(result.error);
            }
          } else {
            alert('В архиве не найден файл data.json');
          }
        } catch (err) {
          alert(`Ошибка распаковки ZIP: ${err.message}`);
        }
      };
      reader.readAsArrayBuffer(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target.result);
        if (imported) {
          const selectedBranches = getSelectedImportBranches();
          if (selectedBranches.size === 0) {
            alert('Выберите хотя бы одну ветку для импорта.');
            return;
          }
          const preview = confirmImportWithPreview(imported, selectedBranches);
          if (!preview.ok) {
            if (!preview.cancelled) alert(preview.error);
            return;
          }
          const result = SyncModule.applyImported(imported, selectedBranches);
          if (result.ok) {
            showToast(result.warnings.length ? `Импорт с предупреждениями (${result.warnings.length})` : 'Резервная копия восстановлена!');
            syncSettingsModal.style.display = 'none';
          } else {
            alert(result.error);
          }
        }
      } catch (err) {
        alert('Ошибка чтения файла');
      }
    };
    reader.readAsText(file);
  });

  if (importScopeSelectAllBtn) {
    importScopeSelectAllBtn.addEventListener('click', () => {
      setAllImportScopes(true);
    });
  }

  if (importScopeClearAllBtn) {
    importScopeClearAllBtn.addEventListener('click', () => {
      setAllImportScopes(false);
    });
  }

  window.addEventListener('online', () => {
    if (dirtyBranches.size > 0) {
      SyncModule.push(true, false);
    } else {
      SyncModule.pull(false);
    }
  });
})();
