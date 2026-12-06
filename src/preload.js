
const {
  contextBridge,
  ipcRenderer
} = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  // 프로그램 정보
  getInfo: () =>
    ipcRenderer.invoke('app:get-info'),

  // Java 검사
  checkJava: () =>
    ipcRenderer.invoke('java:check'),

  // 설치 상태 확인
  getInstallStatus: () =>
    ipcRenderer.invoke('launcher:get-install-status'),

  // 서버 주소 복사
  copyServerAddress: () =>
    ipcRenderer.invoke('app:copy-server'),

  // Minecraft 설치
  installMinecraft: () =>
    ipcRenderer.invoke('minecraft:install'),

  // Fabric 설치
  installFabric: () =>
    ipcRenderer.invoke('fabric:install'),

  // 모드 및 셰이더 설치
  installModpack: () =>
    ipcRenderer.invoke('modpack:install'),

  // 업데이트 확인
  checkForUpdates: () =>
    ipcRenderer.invoke('updater:check'),

  // 업데이트 다운로드
  downloadUpdate: () =>
    ipcRenderer.invoke('updater:download'),

  // 업데이트 설치 및 재시작
  installUpdate: () =>
    ipcRenderer.invoke('updater:install'),

  // Minecraft 설치 진행률
  onInstallProgress: (callback) => {
    const listener = (_event, data) => callback(data);

    ipcRenderer.on('minecraft:install-progress', listener);

    return () => {
      ipcRenderer.removeListener(
        'minecraft:install-progress',
        listener
      );
    };
  },

  // Fabric 설치 진행률
  onFabricInstallProgress: (callback) => {
    const listener = (_event, data) => callback(data);

    ipcRenderer.on('fabric:install-progress', listener);

    return () => {
      ipcRenderer.removeListener(
        'fabric:install-progress',
        listener
      );
    };
  },

  // 모드팩 설치 진행률
  onModpackInstallProgress: (callback) => {
    const listener = (_event, data) => callback(data);

    ipcRenderer.on('modpack:install-progress', listener);

    return () => {
      ipcRenderer.removeListener(
        'modpack:install-progress',
        listener
      );
    };
  },

  // 업데이트 이벤트
  onUpdaterEvent: (callback) => {
    const listener = (_event, data) => callback(data);

    ipcRenderer.on('updater:event', listener);

    return () => {
      ipcRenderer.removeListener(
        'updater:event',
        listener
      );
    };
  },

  // 창 최소화
  minimizeWindow: () =>
    ipcRenderer.invoke('window:minimize'),

  // 창 최대화 / 복원
  toggleMaximizeWindow: () =>
    ipcRenderer.invoke('window:toggle-maximize'),

  // 창 닫기
  closeWindow: () =>
    ipcRenderer.invoke('window:close')
});
