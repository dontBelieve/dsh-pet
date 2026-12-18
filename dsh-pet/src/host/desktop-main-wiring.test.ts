/**
 * 主进程装配的冒烟测试：给定一只宠物，必须真的建出窗口并加载 index.html。
 *
 * 为什么要这一条：runtime 下的模块不在类型检查里，装配错了（参数没解构、路径写错）只会表现成
 * 「桌面上什么都没有」，而按文本断言的守卫看不出这种错。这里用替身 electron 把 main.js 真跑一遍。
 * 不启动真实 Electron、不开窗口：只断言窗口对象被创建、加载的是存在的页面。
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Module from 'node:module';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

const require = createRequire(import.meta.url);

type IpcHandler = (event: { sender: unknown }, payload?: unknown) => void;
type StubWin = {
  loaded?: { file: string };
  visible: boolean;
  calls: { top: unknown[]; ignore: unknown[]; js: string[]; bounds: unknown[]; moveTop: boolean[] };
  emit: (e: string) => void;
};

/** 替身 electron：任意未实现的方法都当空函数，避免逐个补齐。 */
function createFakeElectron(created: StubWin[], ipc?: Map<string, IpcHandler>, lifecycle?: unknown[]): unknown {
  const noop = (): void => {};
  let lastWin: unknown = null;
  const makeWindow = (): unknown => {
    lifecycle?.push('window');
    const listeners = new Map<string, Array<() => void>>();
    const calls = {
      top: [] as unknown[],
      ignore: [] as unknown[],
      js: [] as string[],
      bounds: [] as unknown[],
      moveTop: [] as boolean[],
    };
    const webContents = new Proxy(
      {
        executeJavaScript: async (code: string) => {
          calls.js.push(code);
          return {};
        },
      },
      { get: (target, prop) => (prop in target ? target[prop as keyof typeof target] : noop) },
    );
    const win = {
      id: created.length + 1,
      visible: false,
      calls,
      emit: (ev: string) => (listeners.get(ev) ?? []).forEach((fn) => fn()),
      on: (ev: string, fn: () => void) => listeners.set(ev, [...(listeners.get(ev) ?? []), fn]),
      getNativeWindowHandle: () => Buffer.of(4, 0, 0x40, 0),
      setAlwaysOnTop: (flag: boolean, level?: string) => calls.top.push({ flag, level }),
      setIgnoreMouseEvents: (ignore: boolean, opts?: unknown) => calls.ignore.push({ ignore, opts }),
      loadFile: async (file: string) => {
        record.loaded = { file };
      },
      isDestroyed: () => false,
      isVisible: () => win.visible,
      getBounds: () => ({ x: 0, y: 0, width: 924, height: 700 }),
      getContentBounds: () => ({ x: 0, y: 0, width: 640, height: 360 }),
      setContentBounds: (rect: unknown) => calls.bounds.push(rect),
      moveTop: () => calls.moveTop.push(true),
      webContents,
    };
    const record = win as unknown as StubWin;
    created.push(record);
    lastWin = new Proxy(win, { get: (target, prop) => (prop in target ? target[prop as keyof typeof target] : noop) });
    return lastWin;
  };
  const display = {
    id: 1,
    scaleFactor: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
  };
  const plain = {
    app: {
      whenReady: () => Promise.resolve(),
      getPath: () => tmpdir(),
      getAppPath: () => process.cwd(),
      requestSingleInstanceLock: () => true,
      isPackaged: false,
      commandLine: { appendSwitch: noop },
      dock: { hide: noop },
    },
    BrowserWindow: Object.assign(
      function BrowserWindow() {
        return makeWindow();
      },
      { fromWebContents: () => (ipc ? lastWin : null), getAllWindows: () => [] },
    ),
    systemPreferences: {
      registerDefaults: (defaults: unknown) => lifecycle?.push({ defaults }),
      setUserDefault: () => {
        throw new Error('窗口修复不应持久化用户偏好');
      },
    },
    Menu: { buildFromTemplate: () => ({}) },
    ipcMain: { on: (ch: string, fn: IpcHandler) => ipc?.set(ch, fn) },
    Tray: function Tray() {
      return new Proxy({}, { get: () => noop });
    },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    screen: {
      getPrimaryDisplay: () => display,
      getDisplayMatching: () => display,
      getAllDisplays: () => [display],
      on: noop,
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    },
  };
  const fallback = (obj: object): unknown =>
    new Proxy(obj, { get: (target, prop) => (prop in target ? target[prop as keyof typeof target] : noop) });
  const wrapped = Object.fromEntries(Object.entries(plain).map(([key, value]) => [key, fallback(value as object)]));
  return new Proxy(wrapped, {
    get: (target, prop) => (prop in target ? target[prop as keyof typeof target] : fallback({})),
  });
}

/** 替身 X11 指针：冒烟测试不碰真实 X server；指针自身的行为由 scripts/tests/x11-pointer.test.mjs 覆盖。 */
function createFakeX11Pointer(): unknown {
  return {
    createLinuxPointer: () => ({ get: () => null, start: () => {}, stop: () => {}, probe: async () => null }),
  };
}

test('给定一只宠物：主进程会建梯子窗与宠物窗，并加载存在的页面', async () => {
  const created: StubWin[] = [];
  const originalLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
  const originalSetInterval = globalThis.setInterval;
  const originalEnv = { ...process.env };
  // 建窗后每个窗口会起两条常驻定时器：测试里换成空函数，否则进程不退出
  globalThis.setInterval = (() => 0) as unknown as typeof setInterval;
  (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = function patched(
    request: unknown,
    ...rest: unknown[]
  ) {
    if (request === 'electron') return createFakeElectron(created);
    if (request === '../x11-pointer.js') return createFakeX11Pointer();
    return originalLoad.call(this, request, ...rest);
  };
  process.env.DSH_PET_PETS = JSON.stringify([{ id: 'main', size: 462 }]);
  process.env.DSH_PET_ELECTRON_PATH = process.execPath;
  delete process.env.DSH_PET_BRIDGE;
  delete process.env.DSH_PET_APP_MODE;

  try {
    require(fileURLToPath(new URL('../../runtime/electron-helper/main.js', import.meta.url)));
    // whenReady 的回调是微任务链：等一拍宏任务让它跑完
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    (Module as unknown as { _load: (...args: unknown[]) => unknown })._load = originalLoad;
    globalThis.setInterval = originalSetInterval;
    process.env = originalEnv;
  }

  assert.equal(created.length, 2, '一只宠物必须建出梯子窗和宠物窗');
  // 梯子窗先建、先显示，同为置顶窗时后建的宠物窗才会压在它上面；顺序不能反。
  assert.match(created[0]?.loaded?.file ?? '', /ladder\.html$/, '先建的必须是梯子页');
  assert.ok(existsSync(created[0]!.loaded!.file), '梯子页必须真实存在');
  const loaded = created[1]?.loaded;
  assert.ok(loaded, '宠物窗口必须调用 loadFile（否则窗口是空的）');
  assert.match(loaded.file, /index\.html$/, '加载的必须是渲染端页面');
  assert.ok(existsSync(loaded.file), '页面文件必须真实存在');
});

test('梯子层 IPC：宠物窗口切梯子状态时，只操作对应梯子窗并贴住本体中心', async () => {
  const created: StubWin[] = [];
  const ipc = new Map<string, IpcHandler>();
  const helperDir = fileURLToPath(new URL('../../runtime/electron-helper/', import.meta.url));
  const loader = Module as unknown as { _load: (...args: unknown[]) => unknown };
  const originalLoad = loader._load;
  const originalSetInterval = globalThis.setInterval;
  const originalPlatform = process.platform;
  const originalEnv = { ...process.env };
  globalThis.setInterval = (() => 0) as unknown as typeof setInterval;
  // 与 Linux 用例同一原则：每个 require('electron') 都必须拿到同一份替身，否则主进程 IPC 的
  // BrowserWindow.fromWebContents 会落在另一份 lastWin 闭包里，查不到刚建的宠物窗。
  const fake = createFakeElectron(created, ipc);
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  loader._load = function patched(request: unknown, ...rest: unknown[]) {
    if (request === 'electron') return fake;
    if (String(request).endsWith('x11-pointer.js')) return createFakeX11Pointer();
    return originalLoad.call(this, request, ...rest);
  };
  Object.keys(require.cache).forEach((key) => key.startsWith(helperDir) && delete require.cache[key]);
  process.env.DSH_PET_PETS = JSON.stringify([{ id: 'main', size: 462 }]);
  process.env.DSH_PET_ELECTRON_PATH = process.execPath;
  delete process.env.DSH_PET_BRIDGE;
  delete process.env.DSH_PET_APP_MODE;

  try {
    require(fileURLToPath(new URL('../../runtime/electron-helper/main.js', import.meta.url)));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(created.length, 2, '先建梯子窗、再建宠物窗');
    assert.ok(ipc.has('pet:set-ladder'), '必须注册梯子显隐 IPC');
    const ladder = created[0]!;
    ipc.get('pet:set-bounds')!(
      { sender: {} },
      { x: 0, y: 0, width: 924, height: 743, marginL: 231, marginT: 231, size: 462 },
    );
    ipc.get('pet:set-ladder')!({ sender: {} }, { visible: true, topRatio: 0.25, heightRatio: 0.5 });
    assert.ok(
      ladder.calls.js.some((code) => code.includes("is-on', true")),
      '切到爬梯动作应点亮梯子内容',
    );
    const placed = ladder.calls.bounds[ladder.calls.bounds.length - 1] as
      { x: number; y: number; width: number; height: number } | undefined;
    assert.ok(placed, '亮梯子时应按本体位置摆位');
    assert.equal(placed.width, Math.round(462 * 0.36));
    assert.ok(Math.abs(placed.x + placed.width / 2 - 462) <= 0.5, '梯子中心应贴住宠物本体中心');
    assert.equal(placed.y, Math.round(0.25 * 360));
    assert.equal(placed.height, Math.round(0.5 * 360));
    assert.ok(created[1]!.calls.moveTop.length > 0, '梯子窗被搬动后必须把宠物窗重新提回顶部');
    ipc.get('pet:set-ladder')!({ sender: {} }, { visible: true, topRatio: 0.5, heightRatio: 0.25 });
    const moved = ladder.calls.bounds[ladder.calls.bounds.length - 1] as { y: number; height: number } | undefined;
    assert.equal(moved?.y, Math.round(0.5 * 360), '同名梯子重播时范围也要更新');
    assert.equal(moved?.height, Math.round(0.25 * 360));
    ipc.get('pet:set-ladder')!({ sender: {} }, { visible: false });
    assert.ok(
      ladder.calls.js.some((code) => code.includes("is-on', false")),
      '离开爬梯动作应收起梯子内容',
    );
  } finally {
    loader._load = originalLoad;
    globalThis.setInterval = originalSetInterval;
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    process.env = originalEnv;
    Object.keys(require.cache).forEach((key) => key.startsWith(helperDir) && delete require.cache[key]);
  }
});

test('macOS 在首次建窗前关闭 AppKit 自动跨屏布局，其他平台不调用 macOS 偏好 API', async () => {
  const loader = Module as unknown as { _load: (...args: unknown[]) => unknown };
  const helperDir = fileURLToPath(new URL('../../runtime/electron-helper/', import.meta.url));
  const originalLoad = loader._load;
  const originalPlatform = process.platform;
  const originalEnv = { ...process.env };
  const originalInterval = globalThis.setInterval;
  const originalTimeout = globalThis.setTimeout;
  const noTimer = (() => ({ unref: () => {} })) as unknown as typeof setTimeout;
  globalThis.setTimeout = noTimer;
  globalThis.setInterval = noTimer as unknown as typeof setInterval;
  process.env.DSH_PET_PETS = JSON.stringify([{ id: 'main', size: 462 }]);
  process.env.DSH_PET_FORCE_DSF = '0';
  delete process.env.DSH_PET_BRIDGE;
  delete process.env.DSH_PET_APP_MODE;
  try {
    for (const platform of ['darwin', 'win32', 'linux']) {
      const lifecycle: unknown[] = [];
      const created: StubWin[] = [];
      const fake = createFakeElectron(created, undefined, lifecycle);
      Object.defineProperty(process, 'platform', { value: platform, configurable: true });
      loader._load = (request: unknown, ...rest: unknown[]) => {
        if (request === 'electron') return fake;
        if (String(request).endsWith('x11-pointer.js')) return createFakeX11Pointer();
        return originalLoad.call(Module, request, ...rest);
      };
      Object.keys(require.cache).forEach((key) => key.startsWith(helperDir) && delete require.cache[key]);
      require(helperDir + 'main.js');
      await new Promise((resolve) => originalTimeout(resolve, 30));
      assert.equal(created.length, 2, platform + ' 应建出一个梯子窗和一个宠物窗');
      assert.deepEqual(
        lifecycle,
        platform === 'darwin'
          ? [{ defaults: { NSScreenLayoutAdjustOnWindowMove: false } }, 'window', 'window']
          : ['window', 'window'],
      );
    }
  } finally {
    loader._load = originalLoad;
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    process.env = originalEnv;
    globalThis.setInterval = originalInterval;
    globalThis.setTimeout = originalTimeout;
    Object.keys(require.cache).forEach((key) => key.startsWith(helperDir) && delete require.cache[key]);
  }
});

test('Linux XWayland 窗口接线：裁剪 ShapeInput、重置补刷与静态去重、show/blur 重申置顶、无 SHAPE 回退', async () => {
  const [created, shapeCalls] = [[] as StubWin[], [] as unknown[]];
  const [ipc, ticks] = [new Map<string, IpcHandler>(), [] as Array<{ fn: () => void; ms: number }>];
  let shapeOk = true;
  const helperDir = fileURLToPath(new URL('../../runtime/electron-helper', import.meta.url));
  const loader = Module as unknown as { _load: (...a: unknown[]) => unknown };
  const [realPlat, origLoad, origInt, origEnv] = [process.platform, loader._load, setInterval, { ...process.env }];
  const fake = createFakeElectron(created, ipc);
  const setInputShape = async (_x: number, r: unknown[]) => (shapeCalls.push(r), shapeOk);
  const fakePtr = { start: () => {}, stop: () => {}, get: () => null, setInputShape };
  globalThis.setInterval = ((fn: () => void, ms: number) => (ticks.push({ fn, ms }), { unref: () => {} })) as never;
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
  loader._load = (req: unknown, ...r: unknown[]) => {
    if (req === 'electron') return fake;
    if (String(req).endsWith('x11-taskbar.js')) return { applySkipTaskbar: async () => true };
    const mod = 'x11-pointer.js';
    return String(req).endsWith(mod) ? { createLinuxPointer: () => fakePtr } : origLoad.call(Module, req, ...r);
  };
  Object.keys(require.cache).forEach((k) => k.startsWith(helperDir) && delete require.cache[k]);
  Object.assign(process.env, { DSH_PET_PETS: JSON.stringify([{ id: 'main', size: 462 }]), DSH_PET_FORCE_DSF: '0' });

  try {
    require(helperDir + '/main.js');
    await new Promise((r) => setTimeout(r, 30));
    // created[0] 现在是梯子窗；这条用例只驱动宠物窗口，按加载的页面挑出来。
    const w = created.find((item) => item.loaded?.file.endsWith('index.html'))!;
    const poll = ticks.find((t) => t.ms === 60)!.fn;
    assert.deepEqual([w.calls.ignore.length, shapeCalls.length], [0, 1]);
    w.visible = true;
    w.emit('show');
    w.emit('blur');
    w.emit('restore');
    assert.equal(w.calls.top.length, 4);
    poll();
    const locked = shapeCalls.length;
    poll();
    ipc.get('pet:set-interactive')!({ sender: {} }, true);
    ipc.get('pet:set-interactive')!({ sender: {} }, false);
    assert.equal(shapeCalls.length, locked);

    const setBounds = ipc.get('pet:set-bounds')!;
    const box = (x: number) => ({ x, y: 150, width: 924, height: 743, marginL: 231, marginT: 231, size: 462 });
    setBounds({ sender: {} }, box(420));
    poll();
    const moved = shapeCalls.length;
    assert.ok(moved > locked);
    setBounds({ sender: {} }, box(420));
    assert.equal(shapeCalls.length, moved);
    shapeOk = false;
    setBounds({ sender: {} }, box(430));
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(w.calls.ignore[w.calls.ignore.length - 1], { ignore: true, opts: { forward: true } });
  } finally {
    loader._load = origLoad;
    globalThis.setInterval = origInt;
    Object.defineProperty(process, 'platform', { value: realPlat, configurable: true });
    process.env = origEnv;
  }
});
