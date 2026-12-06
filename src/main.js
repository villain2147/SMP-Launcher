
const {
  app,
  BrowserWindow,
  ipcMain,
  clipboard
} = require('electron');

const { autoUpdater } = require('electron-updater');

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const {
  getVersionList,
  installTask,
  getLoaderArtifactListFor,
  installFabric,
  installDependencies
} = require('@xmcl/installer');

const {
  installModpack,
  checkModpackStatus
} = require('./mod-installer');

const {
  MinecraftFolder,
  Version
} = require('@xmcl/core');

const execFileAsync = promisify(execFile);

const APP_NAME = 'Friends SMP Launcher';
const SERVER_ADDRESS = '';
const MINECRAFT_VERSION = '1.21.11';
const REQUIRED_JAVA_VERSION = 21;

const DOWNLOAD_OPTIONS = {
  assetsDownloadConcurrency: 2,
  librariesDownloadConcurrency: 2
};

const MAX_DOWNLOAD_ATTEMPTS = 3;

let mainWindow;
let installInProgress = false;
let updateCheckStarted = false;

// 공식 Minecraft 폴더
const MINECRAFT_DIR = path.join(
  app.getPath('appData'),
  '.minecraft'
);

const VERSIONS_DIR = path.join(
  MINECRAFT_DIR,
  'versions'
);

// 자동 업데이트 설정
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = false;
autoUpdater.allowDowngrade = false;

// 재시도 대기
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 다운로드 작업 재시도
async function runWithRetry(task, label) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_DOWNLOAD_ATTEMPTS; attempt++) {
    try {
      console.log(`[${label}] ${attempt}/${MAX_DOWNLOAD_ATTEMPTS}회 시도`);
      return await task();
    } catch (error) {
      lastError = error;

      console.error(`[${label}] ${attempt}회차 실패:`, error);

      if (attempt < MAX_DOWNLOAD_ATTEMPTS) {
        await wait(2000 * attempt);
      }
    }
  }

  throw lastError;
}

// Minecraft 설치 여부 확인
function isMinecraftInstalled() {
  const versionDir = path.join(
    VERSIONS_DIR,
    MINECRAFT_VERSION
  );

  const versionJson = path.join(
    versionDir,
    `${MINECRAFT_VERSION}.json`
  );

  const versionJar = path.join(
    versionDir,
    `${MINECRAFT_VERSION}.jar`
  );

  return (
    fs.existsSync(versionJson) &&
    fs.existsSync(versionJar)
  );
}

// 설치된 Fabric 버전 찾기
function findInstalledFabricVersion() {
  if (!fs.existsSync(VERSIONS_DIR)) {
    return null;
  }

  const directories = fs.readdirSync(
    VERSIONS_DIR,
    { withFileTypes: true }
  );

  for (const directory of directories) {
    if (!directory.isDirectory()) continue;

    const versionId = directory.name;

    if (!versionId.toLowerCase().includes('fabric')) {
      continue;
    }

    const versionJsonPath = path.join(
      VERSIONS_DIR,
      versionId,
      `${versionId}.json`
    );

    if (!fs.existsSync(versionJsonPath)) {
      continue;
    }

    try {
      const metadata = JSON.parse(
        fs.readFileSync(versionJsonPath, 'utf8')
      );

      if (metadata.inheritsFrom === MINECRAFT_VERSION) {
        return versionId;
      }
    } catch (error) {
      console.warn('[Fabric 버전 정보 읽기 실패]', versionId, error);
    }
  }

  return null;
}

function getExpectedURL() {
  return pathToFileURL(
    path.join(__dirname, 'index.html')
  ).href;
}

function validateRenderer(event) {
  if (event.senderFrame?.url !== getExpectedURL()) {
    throw new Error('허용되지 않은 요청입니다.');
  }
}

// 설치 진행률 전달
function sendInstallProgress(data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('minecraft:install-progress', data);
  }
}

function sendFabricProgress(data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('fabric:install-progress', data);
  }
}

function sendModpackProgress(data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('modpack:install-progress', data);
  }
}

// 업데이트 이벤트 전달
function sendUpdaterEvent(type, data = {}) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updater:event', {
        type,
        ...data
      });
    }
  }
}

// 자동 업데이트 이벤트
autoUpdater.on('checking-for-update', () => {
  sendUpdaterEvent('checking');
});

autoUpdater.on('update-available', (info) => {
  sendUpdaterEvent('available', {
    version: info.version,
    releaseNotes: info.releaseNotes || ''
  });
});

autoUpdater.on('update-not-available', () => {
  sendUpdaterEvent('not-available');
});

autoUpdater.on('download-progress', (progress) => {
  sendUpdaterEvent('progress', {
    percent: progress.percent,
    transferred: progress.transferred,
    total: progress.total
  });
});

autoUpdater.on('update-downloaded', (info) => {
  sendUpdaterEvent('downloaded', {
    version: info.version
  });
});

autoUpdater.on('error', (error) => {
  console.error('[자동 업데이트 오류]', error);

  sendUpdaterEvent('error', {
    message: error.message
  });
});

// Java 버전 확인
async function checkJava() {
  const javaCandidates = [
    path.join(
      'C:',
      'Program Files',
      'Eclipse Adoptium',
      'jdk-21.0.13.10002-hotspot',
      'bin',
      'java.exe'
    ),
    process.env.JAVA_HOME
      ? path.join(process.env.JAVA_HOME, 'bin', 'java.exe')
      : null,
    'java'
  ].filter(Boolean);

  for (const javaPath of javaCandidates) {
    try {
      const { stdout, stderr } = await execFileAsync(
        javaPath,
        ['-version']
      );

      const output = `${stdout}\n${stderr}`;
      const match = output.match(/version "(\d+)/);

      if (!match) continue;

      const majorVersion = Number(match[1]);

      return {
        installed: true,
        version: majorVersion,
        majorVersion,
        compatible: majorVersion >= REQUIRED_JAVA_VERSION,
        javaPath
      };
    } catch {
      continue;
    }
  }

  return {
    installed: false,
    compatible: false,
    javaPath: null
  };
}

// 창 생성
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 1000,
    minHeight: 650,
    backgroundColor: '#090c0b',
    title: APP_NAME,
    autoHideMenuBar: true,
    frame: false,
    resizable: true,
    maximizable: true,
    minimizable: true,
    closable: true,

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(
    path.join(__dirname, 'index.html')
  );

  mainWindow.webContents.setWindowOpenHandler(() => ({
    action: 'deny'
  }));

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== getExpectedURL()) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 업데이트 확인
async function checkForLauncherUpdates() {
  if (!app.isPackaged) {
    return {
      success: false,
      message: '개발 모드에서는 업데이트를 확인할 수 없습니다.'
    };
  }

  if (updateCheckStarted) {
    return {
      success: false,
      message: '이미 업데이트를 확인하고 있습니다.'
    };
  }

  updateCheckStarted = true;

  try {
    await autoUpdater.checkForUpdates();

    return { success: true };
  } catch (error) {
    console.error('[업데이트 확인 오류]', error);

    return {
      success: false,
      message: error.message
    };
  } finally {
    updateCheckStarted = false;
  }
}

// 업데이트 다운로드
async function downloadLauncherUpdate() {
  if (!app.isPackaged) {
    return {
      success: false,
      message: '개발 모드에서는 업데이트할 수 없습니다.'
    };
  }

  try {
    await autoUpdater.downloadUpdate();

    return { success: true };
  } catch (error) {
    console.error('[업데이트 다운로드 오류]', error);

    return {
      success: false,
      message: error.message
    };
  }
}

// 프로그램 정보
ipcMain.handle('app:get-info', (event) => {
  validateRenderer(event);

  return {
    name: APP_NAME,
    version: app.getVersion(),
    serverAddress: SERVER_ADDRESS,
    minecraftVersion: MINECRAFT_VERSION
  };
});

// 업데이트 확인 IPC
ipcMain.handle('updater:check', async (event) => {
  validateRenderer(event);
  return await checkForLauncherUpdates();
});

// 업데이트 다운로드 IPC
ipcMain.handle('updater:download', async (event) => {
  validateRenderer(event);
  return await downloadLauncherUpdate();
});

// 업데이트 설치 및 재시작 IPC
ipcMain.handle('updater:install', (event) => {
  validateRenderer(event);

  if (!app.isPackaged) {
    return {
      success: false,
      message: '개발 모드에서는 업데이트를 설치할 수 없습니다.'
    };
  }

  autoUpdater.quitAndInstall();

  return { success: true };
});

// Java 검사
ipcMain.handle('java:check', async (event) => {
  validateRenderer(event);
  return await checkJava();
});

// 전체 게임 설치 상태 확인
ipcMain.handle('launcher:get-install-status', async (event) => {
  validateRenderer(event);

  try {
    const minecraftInstalled = isMinecraftInstalled();
    const fabricVersion = findInstalledFabricVersion();

    const modpackStatus = await checkModpackStatus({
      minecraftDir: MINECRAFT_DIR
    });

    const ready =
      minecraftInstalled &&
      Boolean(fabricVersion) &&
      modpackStatus.ready;

    return {
      success: true,
      ready,

      minecraft: {
        installed: minecraftInstalled,
        version: MINECRAFT_VERSION
      },

      fabric: {
        installed: Boolean(fabricVersion),
        versionId: fabricVersion
      },

      modpack: modpackStatus
    };

  } catch (error) {
    console.error('[설치 상태 확인 오류]', error);

    return {
      success: false,
      ready: false,
      message: error.message || '설치 상태를 확인하지 못했습니다.'
    };
  }
});

// 서버 주소 복사
ipcMain.handle('app:copy-server', (event) => {
  validateRenderer(event);

  if (!SERVER_ADDRESS) {
    return {
      success: false,
      message: '서버 주소가 아직 등록되지 않았습니다.'
    };
  }

  clipboard.writeText(SERVER_ADDRESS);

  return {
    success: true,
    message: '서버 주소를 복사했습니다.'
  };
});

// 창 최소화
ipcMain.handle('window:minimize', (event) => {
  validateRenderer(event);
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});

// 창 최대화 / 복원
ipcMain.handle('window:toggle-maximize', (event) => {
  validateRenderer(event);

  const win = BrowserWindow.fromWebContents(event.sender);

  if (!win) return;

  if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
});

// 창 닫기
ipcMain.handle('window:close', (event) => {
  validateRenderer(event);
  BrowserWindow.fromWebContents(event.sender)?.close();
});

// Minecraft 설치
ipcMain.handle('minecraft:install', async (event) => {
  validateRenderer(event);

  if (installInProgress) {
    return {
      success: false,
      message: '다른 설치 작업이 진행 중입니다.'
    };
  }

  installInProgress = true;

  try {
    const java = await checkJava();

    if (!java.installed || !java.compatible) {
      throw new Error('Minecraft 설치 전 Java 21 이상이 필요합니다.');
    }

    if (isMinecraftInstalled()) {
      sendInstallProgress({
        percent: 100,
        status: '이미 설치되어 있음',
        detail: `Minecraft ${MINECRAFT_VERSION} 설치 확인 완료`
      });

      return {
        success: true,
        message: 'Minecraft가 이미 설치되어 있습니다.',
        directory: MINECRAFT_DIR,
        alreadyInstalled: true
      };
    }

    sendInstallProgress({
      percent: 0,
      status: '버전 정보 확인 중...',
      detail: 'Minecraft 설치 정보를 가져오고 있습니다.'
    });

    const versionList = await getVersionList();

    const versionMeta = versionList.versions.find(
      version => version.id === MINECRAFT_VERSION
    );

    if (!versionMeta) {
      throw new Error(`Minecraft ${MINECRAFT_VERSION} 버전을 찾을 수 없습니다.`);
    }

    const minecraftFolder = MinecraftFolder.from(MINECRAFT_DIR);

    await runWithRetry(async () => {
      const task = installTask(
        versionMeta,
        minecraftFolder,
        DOWNLOAD_OPTIONS
      );

      await task.startAndWait({
        onStart(currentTask) {
          sendInstallProgress({
            percent: 0,
            status: '설치 작업 진행 중...',
            detail: currentTask.path || 'Minecraft 파일 처리 중'
          });
        },

        onUpdate(currentTask) {
          const progress = Number(task.progress || 0);
          const total = Number(task.total || 0);

          let percent = 0;

          if (total > 0) {
            percent = Math.floor((progress / total) * 100);
          }

          percent = Math.max(0, Math.min(99, percent));

          sendInstallProgress({
            percent,
            status: 'Minecraft 다운로드 및 설치 중...',
            detail: currentTask.path || '파일 처리 중'
          });
        },

        onFailed(currentTask, error) {
          console.error('[Minecraft 설치 작업 실패]', currentTask.path, error);
        }
      });
    }, 'Minecraft 설치');

    if (!isMinecraftInstalled()) {
      throw new Error('설치 작업은 종료되었지만 Minecraft 파일을 확인할 수 없습니다.');
    }

    sendInstallProgress({
      percent: 100,
      status: '설치 완료',
      detail: `Minecraft ${MINECRAFT_VERSION} 설치가 완료되었습니다.`
    });

    return {
      success: true,
      message: 'Minecraft 설치가 완료되었습니다.',
      directory: MINECRAFT_DIR
    };

  } catch (error) {
    console.error('[Minecraft 설치 오류]', error);

    sendInstallProgress({
      percent: 0,
      status: '설치 실패',
      detail: error.message
    });

    return {
      success: false,
      message: error.message || 'Minecraft 설치에 실패했습니다.'
    };

  } finally {
    installInProgress = false;
  }
});

// Fabric Loader 설치
ipcMain.handle('fabric:install', async (event) => {
  validateRenderer(event);

  if (installInProgress) {
    return {
      success: false,
      message: '다른 설치 작업이 진행 중입니다.'
    };
  }

  installInProgress = true;

  try {
    const java = await checkJava();

    if (!java.installed || !java.compatible) {
      throw new Error('Fabric 설치 전 Java 21 이상이 필요합니다.');
    }

    if (!isMinecraftInstalled()) {
      throw new Error('먼저 Minecraft 설치를 완료해 주세요.');
    }

    const existingFabric = findInstalledFabricVersion();

    if (existingFabric) {
      sendFabricProgress({
        percent: 100,
        status: '이미 설치되어 있음',
        detail: existingFabric
      });

      return {
        success: true,
        message: 'Fabric Loader가 이미 설치되어 있습니다.',
        versionId: existingFabric,
        minecraftVersion: MINECRAFT_VERSION,
        directory: MINECRAFT_DIR,
        alreadyInstalled: true
      };
    }

    sendFabricProgress({
      percent: 0,
      status: 'Fabric 버전 확인 중...',
      detail: 'Minecraft 버전에 맞는 Fabric Loader를 찾고 있습니다.'
    });

    const minecraftFolder = MinecraftFolder.from(MINECRAFT_DIR);

    const artifacts = await getLoaderArtifactListFor(
      MINECRAFT_VERSION
    );

    if (!artifacts || artifacts.length === 0) {
      throw new Error('해당 Minecraft 버전에 맞는 Fabric Loader를 찾을 수 없습니다.');
    }

    const selectedArtifact =
      artifacts.find(item => item.loader.stable) ||
      artifacts[0];

    if (!selectedArtifact) {
      throw new Error('설치할 Fabric Loader를 찾지 못했습니다.');
    }

    const loaderVersion = selectedArtifact.loader.version;

    const fabricVersionId = await runWithRetry(
      () => installFabric(
        selectedArtifact,
        minecraftFolder,
        { side: 'client' }
      ),
      'Fabric Loader 설치'
    );

    sendFabricProgress({
      percent: 55,
      status: '필요한 라이브러리 설치 중...',
      detail: '다운로드 동시 처리량을 제한하고 있습니다.'
    });

    const resolvedVersion = await Version.parse(
      minecraftFolder,
      fabricVersionId
    );

    await runWithRetry(
      () => installDependencies(
        resolvedVersion,
        DOWNLOAD_OPTIONS
      ),
      'Fabric 라이브러리 및 리소스 설치'
    );

    sendFabricProgress({
      percent: 100,
      status: 'Fabric 설치 완료',
      detail: `Minecraft ${MINECRAFT_VERSION} / Fabric ${loaderVersion}`
    });

    return {
      success: true,
      message: 'Fabric 설치가 완료되었습니다.',
      fabricVersion: loaderVersion,
      versionId: fabricVersionId,
      minecraftVersion: MINECRAFT_VERSION,
      directory: MINECRAFT_DIR
    };

  } catch (error) {
    console.error('[Fabric 설치 오류]', error);

    sendFabricProgress({
      percent: 0,
      status: 'Fabric 설치 실패',
      detail: error.message || '알 수 없는 오류가 발생했습니다.'
    });

    return {
      success: false,
      message: error.message || 'Fabric 설치에 실패했습니다.'
    };

  } finally {
    installInProgress = false;
  }
});

// 모드 및 셰이더 자동 설치
ipcMain.handle('modpack:install', async (event) => {
  validateRenderer(event);

  if (installInProgress) {
    return {
      success: false,
      message: '다른 설치 작업이 진행 중입니다.'
    };
  }

  installInProgress = true;

  try {
    if (!isMinecraftInstalled()) {
      throw new Error('먼저 Minecraft 설치를 완료해 주세요.');
    }

    if (!findInstalledFabricVersion()) {
      throw new Error('먼저 Fabric Loader 설치를 완료해 주세요.');
    }

    sendModpackProgress({
      percent: 0,
      status: '설치 준비 중...',
      detail: '필수 모드와 셰이더를 확인하고 있습니다.'
    });

    const result = await installModpack({
      minecraftDir: MINECRAFT_DIR,
      onProgress: sendModpackProgress
    });

    return {
      success: true,
      message: '모드 및 셰이더 설치가 완료되었습니다.',
      ...result
    };

  } catch (error) {
    console.error('[모드팩 설치 오류]', error);

    sendModpackProgress({
      percent: 0,
      status: '설치 실패',
      detail: error.message
    });

    return {
      success: false,
      message: error.message || '모드 설치에 실패했습니다.'
    };

  } finally {
    installInProgress = false;
  }
});

// 앱 준비 완료
app.whenReady().then(() => {
  createWindow();

  // 설치된 프로그램에서만 업데이트 확인
  if (app.isPackaged) {
    setTimeout(() => {
      checkForLauncherUpdates();
    }, 2500);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
