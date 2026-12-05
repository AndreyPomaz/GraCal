(function initPhotoRuntime() {
  if (toggleDrawBtn) {
    toggleDrawBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDrawingMode();
    });
  }

  if (drawColorRed) drawColorRed.addEventListener('click', () => { currentDrawColor = '#ef4444'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });
  if (drawColorBlue) drawColorBlue.addEventListener('click', () => { currentDrawColor = '#38bdf8'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });
  if (drawColorYellow) drawColorYellow.addEventListener('click', () => { currentDrawColor = '#f59e0b'; if (drawCtx) drawCtx.strokeStyle = currentDrawColor; });

  if (clearCanvasBtn) {
    clearCanvasBtn.addEventListener('click', () => {
      if (!drawCtx) return;
      pushDrawSnapshot();
      drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      hasUnsavedDrawChanges = true;
    });
  }

  if (undoCanvasBtn) {
    undoCanvasBtn.addEventListener('click', () => {
      undoLastDrawAction();
    });
  }

  if (discardCanvasBtn) {
    discardCanvasBtn.addEventListener('click', () => {
      if (!isDrawingMode) return;
      if (hasUnsavedDrawChanges && !confirm('Закрыть режим рисования без сохранения пометок?')) return;
      toggleDrawingMode(false);
      showToast('Пометки отменены');
    });
  }

  if (saveCanvasBtn) {
    saveCanvasBtn.addEventListener('click', async () => {
      if (!drawCtx) return;
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = modalImage.naturalWidth;
      tempCanvas.height = modalImage.naturalHeight;
      const tCtx = tempCanvas.getContext('2d');
      tCtx.drawImage(modalImage, 0, 0);
      tCtx.drawImage(drawCanvas, 0, 0);
      let updatedDataUrl = tempCanvas.toDataURL('image/webp', 0.8);
      if (!updatedDataUrl || !updatedDataUrl.startsWith('data:image/webp')) {
        updatedDataUrl = tempCanvas.toDataURL('image/jpeg', 0.75);
      }

      if (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx]) {
        const photoEntry = await createPhotoEntryFromFullDataUrl(updatedDataUrl);
        projectsState[activePhotoMeta.pIdx].attempts[activePhotoMeta.aIdx].photos[activePhotoMeta.imgIdx] = photoEntry;
        saveProjectsState(true);
        scheduleSingleProjectDOMUpdate(activePhotoMeta.pIdx);
        modalImage.src = getPhotoFullSrc(photoEntry);
        clearDrawHistory();
        hasUnsavedDrawChanges = false;
        toggleDrawingMode(false);
        showToast('Пометки успешно сохранены на фото!');
      }
    });
  }

  if (drawCanvas) {
    drawCanvas.addEventListener('mousedown', (e) => {
      if (!isDrawingMode) return;
      isUserDrawing = true;
      pushDrawSnapshot();
      const pos = getCanvasCoords(e);
      drawCtx.beginPath();
      drawCtx.moveTo(pos.x, pos.y);
    });

    window.addEventListener('mousemove', (e) => {
      if (!isDrawingMode || !isUserDrawing) return;
      const pos = getCanvasCoords(e);
      drawCtx.lineTo(pos.x, pos.y);
      drawCtx.stroke();
      hasUnsavedDrawChanges = true;
    });

    window.addEventListener('mouseup', () => { isUserDrawing = false; });

    drawCanvas.addEventListener('touchstart', (e) => {
      if (!isDrawingMode || e.touches.length !== 1) return;
      e.preventDefault();
      isUserDrawing = true;
      pushDrawSnapshot();
      const pos = getCanvasCoords(e);
      drawCtx.beginPath();
      drawCtx.moveTo(pos.x, pos.y);
    }, { passive: false });

    drawCanvas.addEventListener('touchmove', (e) => {
      if (!isDrawingMode || !isUserDrawing || e.touches.length !== 1) return;
      e.preventDefault();
      const pos = getCanvasCoords(e);
      drawCtx.lineTo(pos.x, pos.y);
      drawCtx.stroke();
      hasUnsavedDrawChanges = true;
    }, { passive: false });

    drawCanvas.addEventListener('touchend', () => { isUserDrawing = false; });
  }

  if (prevPhotoBtn) prevPhotoBtn.addEventListener('click', (e) => { e.stopPropagation(); PhotoModule.prev(); });
  if (nextPhotoBtn) nextPhotoBtn.addEventListener('click', (e) => { e.stopPropagation(); PhotoModule.next(); });

  window.addEventListener('keydown', (e) => {
    if (!photoModal || photoModal.style.display !== 'flex') return;
    if (e.key === 'ArrowLeft') { PhotoModule.prev(); }
    else if (e.key === 'ArrowRight') { PhotoModule.next(); }
    else if (e.key === 'Escape') PhotoModule.close();
  });

  if (zoomInBtn) zoomInBtn.addEventListener('click', (e) => { e.stopPropagation(); setZoom(currentZoom + 0.4); updatePhotoTransform(); });
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', (e) => { e.stopPropagation(); setZoom(currentZoom - 0.4); updatePhotoTransform(); });
  if (zoomResetBtn) zoomResetBtn.addEventListener('click', (e) => { e.stopPropagation(); setZoom(1); updatePhotoTransform(); });

  if (downloadPhotoBtn) {
    downloadPhotoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!modalImage.src) return;
      const projName = (projectsState[activePhotoMeta.pIdx] && projectsState[activePhotoMeta.pIdx].name) || 'project';
      const safeName = projName.replace(/[^a-zA-Zа-яА-Я0-9_-]/g, '_');
      const ext = modalImage.src.startsWith('data:image/webp') ? 'webp' : 'jpg';
      const a = document.createElement('a');
      a.href = modalImage.src;
      a.download = `${safeName}_попытка_${activePhotoMeta.aIdx + 1}_фото_${activePhotoMeta.imgIdx + 1}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Фото сохранено на устройство!');
    });
  }

  if (closePhotoModalBtn) closePhotoModalBtn.addEventListener('click', (e) => { e.stopPropagation(); PhotoModule.close(); });
  if (photoModalViewport) photoModalViewport.addEventListener('click', (e) => { if (e.target === photoModalViewport) PhotoModule.close(); });

  if (modalImage) {
    modalImage.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (isDrawingMode) return;
      if (currentZoom > 1) setZoom(1);
      else setZoom(2.5);
      updatePhotoTransform();
    });

    modalImage.addEventListener('mousedown', (e) => {
      if (isDrawingMode || currentZoom <= 1) return;
      e.preventDefault();
      isPanning = true;
      startPanX = e.clientX - panX;
      startPanY = e.clientY - panY;
    });
  }

  if (photoModalViewport) {
    photoModalViewport.addEventListener('wheel', (e) => {
      if (isDrawingMode) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.25 : -0.25;
      setZoom(currentZoom + delta);
      updatePhotoTransform();
    }, { passive: false });

    photoModalViewport.addEventListener('touchstart', (e) => {
      if (isDrawingMode) return;
      if (e.touches.length === 2) {
        e.preventDefault();
        isPanning = false;
        swipeStartX = null;
        initialPinchDistance = getTouchDistance(e.touches);
        initialPinchZoom = currentZoom;
      } else if (e.touches.length === 1) {
        if (currentZoom > 1) {
          isPanning = true;
          startPanX = e.touches[0].clientX - panX;
          startPanY = e.touches[0].clientY - panY;
        } else {
          swipeStartX = e.touches[0].clientX;
        }
      }
    }, { passive: false });

    photoModalViewport.addEventListener('touchmove', (e) => {
      if (isDrawingMode) return;
      if (e.touches.length === 2 && initialPinchDistance) {
        e.preventDefault();
        const newDist = getTouchDistance(e.touches);
        const scaleFactor = newDist / initialPinchDistance;
        setZoom(initialPinchZoom * scaleFactor);
        updatePhotoTransform();
      } else if (e.touches.length === 1 && isPanning && currentZoom > 1) {
        e.preventDefault();
        panX = e.touches[0].clientX - startPanX;
        panY = e.touches[0].clientY - startPanY;
        applySoftPanClamp();
        updatePhotoTransform();
      }
    }, { passive: false });

    photoModalViewport.addEventListener('touchend', (e) => {
      if (isDrawingMode) return;
      if (e.touches.length === 0 && swipeStartX !== null && currentZoom <= 1) {
        const endX = e.changedTouches[0].clientX;
        const diffX = endX - swipeStartX;
        if (Math.abs(diffX) > 60) {
          if (diffX < 0) PhotoModule.next();
          else PhotoModule.prev();
        }
        swipeStartX = null;
      }
      if (e.touches.length < 2) initialPinchDistance = null;
      if (e.touches.length === 0) {
        isPanning = false;
        normalizePanToBounds();
        updatePhotoTransform();
      }
    });
  }

  window.addEventListener('mousemove', (e) => {
    if (!isPanning || isDrawingMode) return;
    panX = e.clientX - startPanX;
    panY = e.clientY - startPanY;
    applySoftPanClamp();
    updatePhotoTransform();
  });

  window.addEventListener('mouseup', () => {
    if (!isPanning) return;
    isPanning = false;
    normalizePanToBounds();
    updatePhotoTransform();
  });
})();
