/**
 * Centralized storage keys and state shape docs for GraCal.
 */
(function initAppConfig(globalObj) {
  const AppStorageKeys = {
    calcHeight: 'grass_calc_h_v3_1',
    calcBust: 'grass_calc_og_v3_1',
    calcHips: 'grass_calc_ob_v3_1',
    savedCalcs: 'alena_grass_saved_calcs_v1',
    projects: 'alena_grass_projects_folders_v1',
    lessons: 'alena_grass_lessons_status_v1',
    collapsed: 'alena_grass_collapsed_blocks_v1',
    pants: 'alena_grass_pants_kochesova_v1',
    themeMode: 'alena_grass_theme_mode_v1',
    lastCloudTs: 'grass_last_cloud_ts',
    pwaBannerDismissedUntil: 'alena_grass_pwa_banner_dismissed_until_v1',
    pwaInstallEvents: 'alena_grass_pwa_install_events_v1',
    backupMeta: 'alena_grass_backup_meta_v1',
    backupReminderSilentUntil: 'alena_grass_backup_reminder_silent_until_v1'
  };

  /**
   * @typedef {Object} PhotoEntry
   * @property {string} full
   * @property {string} thumb
   */

  /**
   * @typedef {Object} AttemptState
   * @property {string} text
   * @property {'work'|'defect'|'approved'} status
   * @property {(string|PhotoEntry)[]} photos
   * @property {boolean[]} [preCutChecklist]
   */

  /**
   * @typedef {Object} ProjectSolutionEntry
   * @property {string} defect
   * @property {string} correction
   * @property {string} result
   * @property {number} at
   */

  /**
   * @typedef {Object} ProjectTimelineEntry
   * @property {number} at
   * @property {string} text
   * @property {string} type
   */

  /**
   * @typedef {Object} ProjectState
   * @property {string} name
   * @property {string} emoji
   * @property {'active'|'fitting'|'done'|'archive'} status
   * @property {boolean} isOpen
   * @property {AttemptState[]} attempts
   * @property {ProjectTimelineEntry[]} [timeline]
   * @property {ProjectSolutionEntry[]} [solutions]
   */

  /**
   * @typedef {Object} DiaryGoalState
   * @property {number} weeklyGoal
   * @property {Object.<string, number>} activity
   */

  globalObj.AppStorageKeys = AppStorageKeys;
  globalObj.AppModules = globalObj.AppModules || {
    calc: {},
    projects: {},
    diary: {},
    pants: {},
    sync: {}
  };
})(window);
