
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MANIFEST_PATH = path.join(
  __dirname,
  'data',
  'mod-manifest.json'
);

const MODRINTH_API = 'https://api.modrinth.com/v2';
const USER_AGENT = 'FriendsSMPLauncher/1.0.0';

const MAX_FILE_SIZE = 250 * 1024 * 1024;

function report(onProgress, percent, status, detail) {
  if (typeof onProgress === 'function') {
    onProgress({ percent, status, detail });
  }
}

async function apiRequest(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT
    },
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(
      `Modrinth API 오류: HTTP ${response.status}`
    );
  }

  return response.json();
}

function isCompatible(version, minecraftVersion, loader) {
  if (!version.game_versions?.includes(minecraftVersion)) {
    return false;
  }

  if (version.version_type !== 'release') {
    return false;
  }

  if (loader && !version.loaders?.includes(loader)) {
    return false;
  }

  return true;
}

async function getProjectVersion(
  project,
  minecraftVersion,
  loader
) {
  const params = new URLSearchParams();

  params.set(
    'game_versions',
    JSON.stringify([minecraftVersion])
  );

  if (loader) {
    params.set(
      'loaders',
      JSON.stringify([loader])
    );
  }

  const versions = await apiRequest(
    `${MODRINTH_API}/project/${encodeURIComponent(project)}/version?${params}`
  );

  const selected = versions.find(version =>
    isCompatible(version, minecraftVersion, loader)
  );

  if (!selected) {
    throw new Error(
      `${project}: Minecraft ${minecraftVersion} 호환 정식 버전을 찾을 수 없습니다.`
    );
  }

  return selected;
}

async function getExactVersion(
  versionId,
  minecraftVersion,
  loader
) {
  const version = await apiRequest(
    `${MODRINTH_API}/version/${encodeURIComponent(versionId)}`
  );

  if (!isCompatible(version, minecraftVersion, loader)) {
    throw new Error(
      `필수 의존성 ${versionId}이 현재 게임 버전과 호환되지 않습니다.`
    );
  }

  return version;
}

function getPrimaryFile(version, expectedExtension) {
  const file =
    version.files?.find(item => item.primary) ||
    version.files?.[0];

  if (!file) {
    throw new Error(
      `${version.name}: 다운로드 파일이 없습니다.`
    );
  }

  const filename = path.basename(file.filename || '');

  if (
    !filename ||
    filename !== file.filename ||
    path.extname(filename).toLowerCase() !== expectedExtension
  ) {
    throw new Error(
      `${version.name}: 올바르지 않은 파일 형식입니다.`
    );
  }

  if (!file.hashes?.sha512) {
    throw new Error(
      `${version.name}: SHA-512 검증 정보가 없습니다.`
    );
  }

  return file;
}

async function downloadVerifiedFile(file, destination) {
  const url = new URL(file.url);

  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'cdn.modrinth.com'
  ) {
    throw new Error('허용되지 않은 다운로드 주소입니다.');
  }

  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT
    },
    signal: AbortSignal.timeout(120000)
  });

  if (!response.ok) {
    throw new Error(
      `파일 다운로드 실패: HTTP ${response.status}`
    );
  }

  const contentLength = Number(
    response.headers.get('content-length') || 0
  );

  if (contentLength > MAX_FILE_SIZE) {
    throw new Error('파일 크기가 허용 범위를 초과했습니다.');
  }

  const buffer = Buffer.from(
    await response.arrayBuffer()
  );

  if (buffer.length > MAX_FILE_SIZE) {
    throw new Error('다운로드 파일이 너무 큽니다.');
  }

  const hash = crypto
    .createHash('sha512')
    .update(buffer)
    .digest('hex');

  if (hash.toLowerCase() !== file.hashes.sha512.toLowerCase()) {
    throw new Error(
      `${file.filename}: SHA-512 검증에 실패했습니다.`
    );
  }

  const temporaryPath = `${destination}.tmp`;

  await fs.writeFile(temporaryPath, buffer);

  await fs.rename(temporaryPath, destination);
}

async function loadManagedFiles(statePath) {
  try {
    const data = await fs.readFile(statePath, 'utf8');
    const parsed = JSON.parse(data);

    if (
      !parsed ||
      typeof parsed.files !== 'object' ||
      Array.isArray(parsed.files)
    ) {
      throw new Error('관리 파일 목록 형식이 잘못되었습니다.');
    }

    return parsed.files;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {};
    }

    throw new Error(
      `런처 관리 파일 목록을 읽을 수 없습니다: ${error.message}`
    );
  }
}

async function saveManagedFiles(statePath, files) {
  const temporaryPath = `${statePath}.tmp`;

  await fs.writeFile(
    temporaryPath,
    JSON.stringify({ files }, null, 2),
    'utf8'
  );

  await fs.rename(temporaryPath, statePath);
}

async function installOneFile(
  version,
  folder,
  expectedExtension,
  managedFiles,
  statePath
) {
  const file = getPrimaryFile(version, expectedExtension);

  const filename = path.basename(file.filename);
  const destination = path.join(folder, filename);
  const relativePath = path.relative(
    path.dirname(statePath),
    destination
  );

  if (
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error('잘못된 설치 경로입니다.');
  }

  const previousHash = managedFiles[relativePath];

  try {
    const existingBuffer = await fs.readFile(destination);

    const existingHash = crypto
      .createHash('sha512')
      .update(existingBuffer)
      .digest('hex');

    if (existingHash === file.hashes.sha512) {
      managedFiles[relativePath] = existingHash;
      await saveManagedFiles(statePath, managedFiles);

      return '이미 설치됨';
    }

    if (!previousHash || existingHash !== previousHash) {
      throw new Error(
        `${filename} 파일이 이미 존재하지만 런처가 관리하는 파일이 아닙니다. 기존 파일을 보호하기 위해 덮어쓰지 않았습니다.`
      );
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  await fs.mkdir(folder, { recursive: true });

  await downloadVerifiedFile(file, destination);

  managedFiles[relativePath] = file.hashes.sha512;

  await saveManagedFiles(statePath, managedFiles);

  return '설치 완료';
}

async function installModpack(options = {}) {
  const {
    minecraftDir,
    onProgress
  } = options;

  if (!minecraftDir) {
    throw new Error('Minecraft 설치 경로가 필요합니다.');
  }

  const manifest = JSON.parse(
    await fs.readFile(MANIFEST_PATH, 'utf8')
  );

  const minecraftVersion = manifest.minecraftVersion;
  const loader = manifest.loader;

  if (
    manifest.manifestVersion !== 1 ||
    !minecraftVersion ||
    loader !== 'fabric' ||
    !Array.isArray(manifest.mods) ||
    !Array.isArray(manifest.shaderpacks)
  ) {
    throw new Error('모드 설치 목록 파일이 올바르지 않습니다.');
  }

  const modsDir = path.join(minecraftDir, 'mods');
  const shadersDir = path.join(minecraftDir, 'shaderpacks');

  const statePath = path.join(
    minecraftDir,
    '.friends-smp-managed.json'
  );

  const managedFiles = await loadManagedFiles(statePath);

  const resolved = new Map();
  const resolving = new Set();

  async function resolveMod(project, versionId = null) {
    if (resolved.has(project)) {
      return;
    }

    if (resolving.has(project)) {
      return;
    }

    resolving.add(project);

    const version = versionId
      ? await getExactVersion(
          versionId,
          minecraftVersion,
          loader
        )
      : await getProjectVersion(
          project,
          minecraftVersion,
          loader
        );

    if (version.project_id !== project && versionId) {
      throw new Error('모드 의존성 정보가 일치하지 않습니다.');
    }

    for (const dependency of version.dependencies || []) {
      if (dependency.dependency_type !== 'required') {
        continue;
      }

      if (dependency.version_id) {
        const dependencyVersion = await getExactVersion(
          dependency.version_id,
          minecraftVersion,
          loader
        );

        await resolveMod(
          dependencyVersion.project_id,
          dependency.version_id
        );
      } else if (dependency.project_id) {
        await resolveMod(dependency.project_id);
      }
    }

    resolving.delete(project);
    resolved.set(project, version);
  }

  report(
    onProgress,
    0,
    '호환성 확인 중...',
    'Modrinth에서 모드 버전을 확인하고 있습니다.'
  );

  for (const mod of manifest.mods) {
    if (!mod.required) continue;

    await resolveMod(mod.project);
  }

  const shaderVersions = [];

  for (const shader of manifest.shaderpacks) {
    if (!shader.required) continue;

    const projectInfo = await apiRequest(
      `${MODRINTH_API}/project/${encodeURIComponent(shader.project)}`
    );

    if (projectInfo.project_type !== 'shader') {
      throw new Error(
        `${shader.name}: 셰이더 프로젝트가 아닙니다.`
      );
    }

    const version = await getProjectVersion(
      shader.project,
      minecraftVersion,
      null
    );

    shaderVersions.push({
      name: shader.name,
      version
    });
  }

  const tasks = [
    ...Array.from(resolved.values()).map(version => ({
      name: version.name,
      version,
      folder: modsDir,
      extension: '.jar'
    })),
    ...shaderVersions.map(item => ({
      name: item.name,
      version: item.version,
      folder: shadersDir,
      extension: '.zip'
    }))
  ];

  let completed = 0;

  for (const task of tasks) {
    const percent = Math.floor(
      (completed / tasks.length) * 100
    );

    report(
      onProgress,
      percent,
      '모드 설치 중...',
      `${task.name} 확인 및 설치`
    );

    const result = await installOneFile(
      task.version,
      task.folder,
      task.extension,
      managedFiles,
      statePath
    );

    completed++;

    report(
      onProgress,
      Math.floor((completed / tasks.length) * 100),
      result,
      task.name
    );
  }

  report(
    onProgress,
    100,
    '모드 설치 완료',
    `모드 ${resolved.size}개 및 셰이더 ${shaderVersions.length}개 확인 완료`
  );

  return {
    success: true,
    modCount: resolved.size,
    shaderCount: shaderVersions.length
  };
}


async function checkModpackStatus(options = {}) {
  const { minecraftDir } = options;

  if (!minecraftDir) {
    throw new Error('Minecraft 설치 경로가 필요합니다.');
  }

  const manifest = JSON.parse(
    await fs.readFile(MANIFEST_PATH, 'utf8')
  );

  const minecraftVersion = manifest.minecraftVersion;
  const loader = manifest.loader;

  if (
    manifest.manifestVersion !== 1 ||
    !minecraftVersion ||
    loader !== 'fabric' ||
    !Array.isArray(manifest.mods) ||
    !Array.isArray(manifest.shaderpacks)
  ) {
    throw new Error('모드 설치 목록 파일이 올바르지 않습니다.');
  }

  const modsDir = path.join(minecraftDir, 'mods');
  const shadersDir = path.join(minecraftDir, 'shaderpacks');

  const statePath = path.join(
    minecraftDir,
    '.friends-smp-managed.json'
  );

  const managedFiles = await loadManagedFiles(statePath);

  const resolved = new Map();
  const resolving = new Set();

  async function resolveMod(project, versionId = null) {
    if (resolved.has(project) || resolving.has(project)) {
      return;
    }

    resolving.add(project);

    const version = versionId
      ? await getExactVersion(versionId, minecraftVersion, loader)
      : await getProjectVersion(project, minecraftVersion, loader);

    if (version.project_id !== project && versionId) {
      throw new Error('모드 의존성 정보가 일치하지 않습니다.');
    }

    for (const dependency of version.dependencies || []) {
      if (dependency.dependency_type !== 'required') {
        continue;
      }

      if (dependency.version_id) {
        const dependencyVersion = await getExactVersion(
          dependency.version_id,
          minecraftVersion,
          loader
        );

        await resolveMod(
          dependencyVersion.project_id,
          dependency.version_id
        );
      } else if (dependency.project_id) {
        await resolveMod(dependency.project_id);
      }
    }

    resolving.delete(project);
    resolved.set(project, version);
  }

  for (const mod of manifest.mods) {
    if (mod.required) {
      await resolveMod(mod.project);
    }
  }

  const shaderVersions = [];

  for (const shader of manifest.shaderpacks) {
    if (!shader.required) continue;

    const projectInfo = await apiRequest(
      `${MODRINTH_API}/project/${encodeURIComponent(shader.project)}`
    );

    if (projectInfo.project_type !== 'shader') {
      throw new Error(
        `${shader.name}: 셰이더 프로젝트가 아닙니다.`
      );
    }

    const version = await getProjectVersion(
      shader.project,
      minecraftVersion,
      null
    );

    shaderVersions.push({
      name: shader.name,
      version
    });
  }

  const tasks = [
    ...Array.from(resolved.values()).map(version => ({
      name: version.name,
      version,
      folder: modsDir,
      extension: '.jar'
    })),
    ...shaderVersions.map(item => ({
      name: item.name,
      version: item.version,
      folder: shadersDir,
      extension: '.zip'
    }))
  ];

  const results = [];

  for (const task of tasks) {
    const file = getPrimaryFile(
      task.version,
      task.extension
    );

    const filename = path.basename(file.filename);
    const destination = path.join(task.folder, filename);

    const relativePath = path.relative(
      path.dirname(statePath),
      destination
    );

    if (
      relativePath.startsWith('..') ||
      path.isAbsolute(relativePath)
    ) {
      throw new Error('잘못된 설치 경로입니다.');
    }

    let status = 'missing';

    try {
      const existingBuffer = await fs.readFile(destination);

      const existingHash = crypto
        .createHash('sha512')
        .update(existingBuffer)
        .digest('hex');

      if (
        existingHash.toLowerCase() ===
        file.hashes.sha512.toLowerCase()
      ) {
        status = 'installed';
      } else if (
        managedFiles[relativePath] &&
        existingHash.toLowerCase() ===
        managedFiles[relativePath].toLowerCase()
      ) {
        status = 'update';
      } else {
        status = 'conflict';
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    results.push({
      name: task.name,
      filename,
      type: task.extension === '.jar' ? 'mod' : 'shader',
      status
    });
  }

  const installedCount = results.filter(
    item => item.status === 'installed'
  ).length;

  const missingCount = results.filter(
    item => item.status === 'missing'
  ).length;

  const updateCount = results.filter(
    item => item.status === 'update'
  ).length;

  const conflictCount = results.filter(
    item => item.status === 'conflict'
  ).length;

  return {
    success: true,
    ready:
      missingCount === 0 &&
      updateCount === 0 &&
      conflictCount === 0,
    total: results.length,
    installedCount,
    missingCount,
    updateCount,
    conflictCount,
    modCount: resolved.size,
    shaderCount: shaderVersions.length,
    files: results
  };
}

module.exports = {
  installModpack,
  checkModpackStatus
};
