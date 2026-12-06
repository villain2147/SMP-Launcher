
console.log('Friends SMP Launcher 실행 확인');

const navItems = document.querySelectorAll('.nav-item');
const pages = document.querySelectorAll('.page');

const pageTitle = document.getElementById('page-title');
const toast = document.getElementById('toast');

// Minecraft 설치 요소
const installButton = document.getElementById('install-minecraft-button');
const installStatus = document.getElementById('install-status');
const installPercent = document.getElementById('install-percent');
const installProgress = document.getElementById('install-progress');
const installDetail = document.getElementById('install-detail');

// Fabric 설치 요소
const fabricInstallButton = document.getElementById('install-fabric-button');
const fabricInstallStatus = document.getElementById('fabric-install-status');
const fabricInstallPercent = document.getElementById('fabric-install-percent');
const fabricInstallProgress = document.getElementById('fabric-install-progress');
const fabricInstallDetail = document.getElementById('fabric-install-detail');

// 통합 게임 진행률 요소
const playButton = document.getElementById('play-button');
const progressPanel = document.getElementById('game-progress-panel');
const totalProgressPercent = document.getElementById('game-progress-percent');
const totalProgressFill = document.getElementById('game-progress-fill');
const totalProgressStatus = document.getElementById('game-progress-status');
const totalProgressStep = document.getElementById('game-progress-step');

const notice = document.getElementById('play-notice');

let toastTimer;
let gamePreparationInProgress = false;
let gamePrepared = false;
let currentGameStage = null;
let currentTotalProgress = 0;

const titles = {
  home: '홈',
  mods: '모드 관리',
  server: '서버 정보',
  settings: '설정'
};

// 전체 진행률 단계별 가중치
const progressStages = {
  minecraft: {
    start: 0,
    end: 35,
    number: '1 / 3',
    name: 'Minecraft 설치 및 업데이트'
  },
  fabric: {
    start: 35,
    end: 50,
    number: '2 / 3',
    name: 'Fabric Loader 설치'
  },
  modpack: {
    start: 50,
    end: 100,
    number: '3 / 3',
    name: '모드 및 셰이더 설치'
  }
};

// 메뉴 이동
navItems.forEach((button) => {
  button.addEventListener('click', () => {
    const pageName = button.dataset.page;

    navItems.forEach((item) => item.classList.remove('active'));
    pages.forEach((page) => page.classList.remove('active'));

    button.classList.add('active');

    const targetPage = document.getElementById(`page-${pageName}`);

    if (targetPage) {
      targetPage.classList.add('active');
    }

    pageTitle.textContent = titles[pageName] || pageName;
  });
});

// 알림 표시
function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// 통합 진행률 표시
function updateTotalProgress(percent, status, step) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));

  currentTotalProgress = Math.max(currentTotalProgress, safePercent);

  totalProgressFill.style.width = `${currentTotalProgress}%`;
  totalProgressPercent.textContent = `${currentTotalProgress}%`;
  totalProgressStatus.textContent = status || '설치 중';
  totalProgressStep.textContent = step || '';

  if (gamePreparationInProgress) {
    playButton.innerHTML =
      `<span>⏳</span> 설치 중... ${currentTotalProgress}%`;
  }
}

// 진행률 패널 표시
function showProgressPanel() {
  progressPanel.classList.add('active');
}

// 단계별 진행률 변환
function updateUnifiedProgress(stageName, data) {
  if (currentGameStage !== stageName) return;

  const stage = progressStages[stageName];
  if (!stage) return;

  const stagePercent = Math.max(
    0,
    Math.min(100, Number(data.percent) || 0)
  );

  const totalPercent =
    stage.start +
    ((stage.end - stage.start) * stagePercent / 100);

  updateTotalProgress(
    totalPercent,
    data.status || stage.name,
    stage.number
  );
}

// 단계 시작
function startGameStage(stageName) {
  currentGameStage = stageName;

  const stage = progressStages[stageName];

  updateTotalProgress(
    stage.start,
    stage.name,
    stage.number
  );
}

// 단계 완료
function completeGameStage(stageName) {
  const stage = progressStages[stageName];

  updateTotalProgress(
    stage.end,
    `${stage.name} 완료`,
    stage.number
  );
}

// Minecraft 설치 진행률
function updateInstallProgress(data) {
  const percent = Math.max(
    0,
    Math.min(100, Number(data.percent) || 0)
  );

  installProgress.style.width = `${percent}%`;
  installPercent.textContent = `${percent}%`;
  installStatus.textContent = data.status || '설치 중';
  installDetail.textContent = data.detail || '';

  updateUnifiedProgress('minecraft', data);
}

// Fabric 설치 진행률
function updateFabricProgress(data) {
  const percent = Math.max(
    0,
    Math.min(100, Number(data.percent) || 0)
  );

  fabricInstallProgress.style.width = `${percent}%`;
  fabricInstallPercent.textContent = `${percent}%`;
  fabricInstallStatus.textContent = data.status || '설치 중';
  fabricInstallDetail.textContent = data.detail || '';

  updateUnifiedProgress('fabric', data);
}

// 모드 및 셰이더 설치 진행률
function updateModpackProgress(data) {
  updateUnifiedProgress('modpack', data);
}

// Java 검사
async function initializeJava() {
  try {
    const result = await window.launcherAPI.checkJava();
    const javaStatus = document.getElementById('java-status');

    let message;

    if (!result.installed) {
      message = 'Java가 설치되어 있지 않거나 찾을 수 없습니다.';
    } else if (!result.compatible) {
      message = `Java ${result.version} 감지됨. Java 21 이상이 필요합니다.`;
    } else {
      message = `Java ${result.version} 확인 완료`;
    }

    if (javaStatus) {
      javaStatus.textContent = message;
    }

    console.log('[Java 검사]', result);

    if (!result.installed || !result.compatible) {
      showToast(message);
    }
  } catch (error) {
    console.error('[Java 검사 오류]', error);
    showToast('Java 검사 중 오류가 발생했습니다.');
  }
}

// 설치 상태 확인
async function initializeInstallStatus() {
  try {
    playButton.disabled = true;
    playButton.innerHTML = '<span>⏳</span> 상태 확인 중...';

    if (notice) {
      notice.textContent =
        'Minecraft, Fabric 및 모드 설치 상태를 확인하고 있습니다.';
    }

    const result = await window.launcherAPI.getInstallStatus();

    if (!result || !result.success) {
      gamePrepared = false;
      playButton.innerHTML = '<span>↻</span> 설치 확인 필요';

      if (notice) {
        notice.textContent =
          result?.message || '설치 상태를 확인하지 못했습니다.';
      }

      return;
    }

    gamePrepared = result.ready;

    if (gamePrepared) {
      playButton.innerHTML = '<span>▶</span> 실행';

      if (notice) {
        notice.textContent =
          '게임 준비 완료! Microsoft 로그인 연결을 기다리고 있습니다.';
      }
    } else {
      playButton.innerHTML = '<span>↓</span> 게임 준비';

      const missing = result.modpack?.missingCount || 0;
      const updates = result.modpack?.updateCount || 0;
      const conflicts = result.modpack?.conflictCount || 0;

      if (notice) {
        notice.textContent =
          `설치 확인 필요: 누락 ${missing}개 / 업데이트 ${updates}개 / 충돌 ${conflicts}개`;
      }
    }

    console.log('[설치 상태]', result);

  } catch (error) {
    console.error('[설치 상태 확인 오류]', error);

    gamePrepared = false;
    playButton.innerHTML = '<span>↻</span> 다시 확인';

    if (notice) {
      notice.textContent = '설치 상태 확인 중 오류가 발생했습니다.';
    }
  } finally {
    playButton.disabled = false;
  }
}

// 프로그램 정보 표시
async function initializeLauncher() {
  try {
    const info = await window.launcherAPI.getInfo();

    document.getElementById('app-version').textContent =
      `Launcher v${info.version}`;

    document.getElementById('settings-version').textContent =
      `버전: ${info.version}`;

    const address = document.getElementById('server-address');

    if (info.serverAddress) {
      address.textContent = info.serverAddress;
    }

    console.log('[런처 정보]', info);

    await initializeJava();
    await initializeInstallStatus();

  } catch (error) {
    showToast('프로그램 정보를 불러오지 못했습니다.');
    console.error(error);
  }
}

// 설치 진행률 이벤트
window.launcherAPI.onInstallProgress(updateInstallProgress);
window.launcherAPI.onFabricInstallProgress(updateFabricProgress);
window.launcherAPI.onModpackInstallProgress(updateModpackProgress);

// ==============================
// 런처 자동 업데이트
// ==============================

let updateAvailable = false;
let updateDownloaded = false;
let updateDownloadStarted = false;

const updatePanel = document.createElement('div');

updatePanel.id = 'launcher-update-panel';

updatePanel.style.cssText = `
  display: none;
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 340px;
  padding: 20px;
  background: #111815;
  border: 1px solid #285c3b;
  border-radius: 12px;
  color: #ffffff;
  z-index: 9999;
  box-shadow: 0 8px 30px rgba(0,0,0,0.4);
`;

updatePanel.innerHTML = `
  <div style="font-size: 16px; font-weight: bold; margin-bottom: 8px;">
    런처 업데이트
  </div>

  <div id="update-message" style="font-size: 13px; color: #b8c8bd; margin-bottom: 14px;">
    업데이트 상태를 확인하고 있습니다.
  </div>

  <div style="height: 6px; background: #26332b; border-radius: 10px; overflow: hidden; margin-bottom: 8px;">
    <div id="update-progress-fill" style="height: 100%; width: 0%; background: #35c46a; transition: width 0.2s;"></div>
  </div>

  <div id="update-progress-text" style="font-size: 12px; color: #aab8ae; margin-bottom: 14px;">
    0%
  </div>

  <div style="display: flex; gap: 8px;">
    <button id="update-action-button" style="flex: 1; padding: 10px; background: #25a956; border: none; border-radius: 7px; color: white; cursor: pointer;">
      업데이트
    </button>

    <button id="update-later-button" style="padding: 10px 14px; background: #29332d; border: none; border-radius: 7px; color: white; cursor: pointer;">
      나중에
    </button>
  </div>
`;

document.body.appendChild(updatePanel);

const updateMessage = document.getElementById('update-message');
const updateProgressFill = document.getElementById('update-progress-fill');
const updateProgressText = document.getElementById('update-progress-text');
const updateActionButton = document.getElementById('update-action-button');
const updateLaterButton = document.getElementById('update-later-button');

function showUpdatePanel(message) {
  updateMessage.textContent = message;
  updatePanel.style.display = 'block';
}

function hideUpdatePanel() {
  updatePanel.style.display = 'none';
}

updateLaterButton.addEventListener('click', () => {
  if (!updateDownloaded) {
    hideUpdatePanel();
  }
});

updateActionButton.addEventListener('click', async () => {
  try {
    if (updateDownloaded) {
      updateActionButton.disabled = true;
      updateActionButton.textContent = '재시작 중...';

      await window.launcherAPI.installUpdate();
      return;
    }

    if (updateAvailable && !updateDownloadStarted) {
      updateDownloadStarted = true;
      updateActionButton.disabled = true;
      updateActionButton.textContent = '다운로드 중...';

      updateMessage.textContent = '업데이트 파일을 다운로드하고 있습니다.';

      const result = await window.launcherAPI.downloadUpdate();

      if (result && result.success === false) {
        throw new Error(result.message || '업데이트 다운로드를 시작하지 못했습니다.');
      }
    }
  } catch (error) {
    console.error('[업데이트 오류]', error);

    updateDownloadStarted = false;
    updateActionButton.disabled = false;
    updateActionButton.textContent = '다시 시도';

    updateMessage.textContent =
      error.message || '업데이트 처리 중 오류가 발생했습니다.';
  }
});

// 메인 프로세스에서 전달하는 업데이트 이벤트
window.launcherAPI.onUpdaterEvent((event) => {
  console.log('[런처 업데이트]', event);

  switch (event.type) {
    case 'checking':
      console.log('업데이트 확인 중...');
      break;

    case 'available':
      updateAvailable = true;
      updateDownloaded = false;
      updateDownloadStarted = false;

      updateActionButton.disabled = false;
      updateActionButton.textContent = '업데이트';

      updateProgressFill.style.width = '0%';
      updateProgressText.textContent = '0%';

      showUpdatePanel(
        `새 버전 ${event.version || ''}을(를) 사용할 수 있습니다.`
      );
      break;

    case 'not-available':
      console.log('최신 버전을 사용 중입니다.');
      break;

    case 'progress': {
      const percent = Math.max(
        0,
        Math.min(100, Number(event.percent) || 0)
      );

      updateProgressFill.style.width = `${percent}%`;
      updateProgressText.textContent = `${percent.toFixed(1)}%`;
      updateMessage.textContent = '업데이트를 다운로드하고 있습니다.';
      break;
    }

    case 'downloaded':
      updateDownloaded = true;
      updateActionButton.disabled = false;
      updateActionButton.textContent = '지금 재시작';

      updateProgressFill.style.width = '100%';
      updateProgressText.textContent = '100%';

      showUpdatePanel('업데이트 다운로드가 완료되었습니다.');
      break;

    case 'error':
      updateDownloadStarted = false;
      updateActionButton.disabled = false;
      updateActionButton.textContent = '다시 시도';

      showUpdatePanel(
        event.message || '업데이트 중 오류가 발생했습니다.'
      );
      break;
  }
});

// 업데이트 확인 버튼
async function checkLauncherUpdate() {
  try {
    const result = await window.launcherAPI.checkForUpdates();

    if (result && result.success === false) {
      console.error('[업데이트 확인 실패]', result.message);
    }
  } catch (error) {
    console.error('[업데이트 확인 오류]', error);
  }
}

// Minecraft 개별 설치 버튼
installButton.addEventListener('click', async () => {
  installButton.disabled = true;
  installButton.innerHTML = '<span>↓</span> 설치 중...';

  updateInstallProgress({
    percent: 0,
    status: '설치 준비 중...',
    detail: '잠시 기다려 주세요.'
  });

  try {
    const result = await window.launcherAPI.installMinecraft();

    if (result.success) {
      updateInstallProgress({
        percent: 100,
        status: '설치 완료',
        detail: result.directory
      });

      showToast(result.message);
    } else {
      installStatus.textContent = '설치 실패';
      installDetail.textContent = result.message;
      showToast(result.message);
    }
  } catch (error) {
    console.error('[설치 버튼 오류]', error);

    installStatus.textContent = '설치 실패';
    installDetail.textContent = error.message;

    showToast('Minecraft 설치 중 오류가 발생했습니다.');
  } finally {
    installButton.disabled = false;
    installButton.innerHTML = '<span>↓</span> Minecraft 설치';
  }
});

// Fabric 개별 설치 버튼
fabricInstallButton.addEventListener('click', async () => {
  fabricInstallButton.disabled = true;
  fabricInstallButton.innerHTML = '<span>↓</span> 설치 중...';

  updateFabricProgress({
    percent: 0,
    status: '설치 준비 중...',
    detail: 'Fabric Loader를 준비하고 있습니다.'
  });

  try {
    const result = await window.launcherAPI.installFabric();

    if (result.success) {
      updateFabricProgress({
        percent: 100,
        status: '설치 완료',
        detail: `Fabric ${result.fabricVersion} 설치 완료`
      });

      showToast(result.message);
      console.log('[Fabric 설치 완료]', result);
    } else {
      fabricInstallStatus.textContent = '설치 실패';
      fabricInstallDetail.textContent = result.message;
      showToast(result.message);
    }
  } catch (error) {
    console.error('[Fabric 설치 버튼 오류]', error);

    fabricInstallStatus.textContent = '설치 실패';
    fabricInstallDetail.textContent = error.message;

    showToast('Fabric 설치 중 오류가 발생했습니다.');
  } finally {
    fabricInstallButton.disabled = false;
    fabricInstallButton.innerHTML = '<span>↓</span> Fabric 설치';
  }
});

// 게임 준비 및 실행 버튼
playButton.addEventListener('click', async () => {
  if (gamePrepared) {
    showToast('실제 게임 실행은 Microsoft 로그인 기능 연결 후 사용할 수 있습니다.');
    return;
  }

  if (gamePreparationInProgress) return;

  gamePreparationInProgress = true;
  currentTotalProgress = 0;

  playButton.disabled = true;
  playButton.innerHTML = '<span>⏳</span> 준비 중...';

  showProgressPanel();

  if (notice) {
    notice.textContent = '게임 파일을 확인하고 있습니다.';
  }

  const steps = [
    {
      key: 'minecraft',
      action: () => window.launcherAPI.installMinecraft()
    },
    {
      key: 'fabric',
      action: () => window.launcherAPI.installFabric()
    },
    {
      key: 'modpack',
      action: () => window.launcherAPI.installModpack()
    }
  ];

  try {
    for (const step of steps) {
      const stage = progressStages[step.key];

      startGameStage(step.key);

      updateTotalProgress(
        stage.start,
        `${stage.name} 확인 중`,
        stage.number
      );

      const result = await step.action();

      if (!result || !result.success) {
        throw new Error(
          result?.message || `${stage.name} 준비에 실패했습니다.`
        );
      }

      completeGameStage(step.key);

      console.log(`[게임 준비 완료] ${stage.name}`, result);
    }

    currentGameStage = null;

    updateTotalProgress(100, '게임 준비 완료', '완료');

    gamePrepared = true;
    playButton.innerHTML = '<span>▶</span> 실행';

    if (notice) {
      notice.textContent =
        '게임 준비 완료! Microsoft 로그인 연결을 기다리고 있습니다.';
    }

    showToast('게임 준비가 완료되었습니다!');
  } catch (error) {
    console.error('[게임 준비 오류]', error);

    currentGameStage = null;

    totalProgressStatus.textContent = '준비 실패';
    totalProgressStep.textContent = '오류';

    playButton.innerHTML = '<span>↻</span> 다시 시도';

    if (notice) {
      notice.textContent = error.message;
    }

    showToast(error.message || '게임 준비 중 오류가 발생했습니다.');
  } finally {
    gamePreparationInProgress = false;
    playButton.disabled = false;
  }
});

// 서버 주소 복사
document.getElementById('copy-button').addEventListener('click', async () => {
  try {
    const result = await window.launcherAPI.copyServerAddress();
    showToast(result.message);
  } catch (error) {
    console.error(error);
    showToast('서버 주소 복사에 실패했습니다.');
  }
});

// 런처 초기화
initializeLauncher();

// 자동 업데이트 확인
checkLauncherUpdate();

// 커스텀 창 제어
document.getElementById('minimize-window').addEventListener('click', () => {
  window.launcherAPI.minimizeWindow();
});

document.getElementById('maximize-window').addEventListener('click', () => {
  window.launcherAPI.toggleMaximizeWindow();
});

document.getElementById('close-window').addEventListener('click', () => {
  window.launcherAPI.closeWindow();
});
