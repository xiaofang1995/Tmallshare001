const path = require('path');
const fs = require('fs');

const ROOT_DIR = path.resolve(__dirname, '..');

const PATHS = {
    ROOT: ROOT_DIR,
    DATABASE_DIR: path.join(ROOT_DIR, '00_Shared_Database'),
    DB_FILE: path.join(ROOT_DIR, '00_Shared_Database', 'InaMatrix.db'),
    DOWNLOADS: path.join(ROOT_DIR, '00_Shared_Downloads'),
    PROFILES: path.join(ROOT_DIR, '00_Shared_Profiles'),
    UTILS: path.join(ROOT_DIR, '00_Shared_Utils'),
    APP1: path.join(ROOT_DIR, 'App1_Study_Abroad'),
    APP2: path.join(ROOT_DIR, 'App2_Tmall_Data'),
    APP3: path.join(ROOT_DIR, 'App3_Super_Admin'),
    APP4: path.join(ROOT_DIR, 'App4_Competitor_Monitor'),
    APP5: path.join(ROOT_DIR, 'App5_Viomi_Omnichannel'),
    APP6: path.join(ROOT_DIR, 'App6_Data_Report (App6_数据汇报引擎)')
};

[PATHS.DATABASE_DIR, PATHS.DOWNLOADS, PATHS.PROFILES, PATHS.UTILS].forEach(dir => {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const ENV_CONFIG = {
    ROOT: PATHS.ROOT,
    DATABASE_PATH: PATHS.DB_FILE,
    DB_FILE: PATHS.DB_FILE,
    DATABASE_DIR: PATHS.DATABASE_DIR,
    DOWNLOADS_DIR: PATHS.DOWNLOADS,
    PROFILES_DIR: PATHS.PROFILES,
    UTILS_DIR: PATHS.UTILS,
    APP_DIR: {
        STUDY_ABROAD: PATHS.APP1,
        TMALL_DATA: PATHS.APP2,
        SUPER_ADMIN: PATHS.APP3,
        COMPETITOR_MONITOR: PATHS.APP4,
        VIOMI_OMNICHANNEL: PATHS.APP5,
        DATA_REPORT: PATHS.APP6
    }
};

module.exports = {
    ...ENV_CONFIG,
    ENV_CONFIG,
    PATHS
};
