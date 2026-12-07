import { type SyntheticEvent, useEffect, useRef, useState } from 'react';

const SCRIPT_URL = '/scripts/bangumi-proxy.worker.js';
const COPY_LABELS = {
  idle: '复制脚本',
  copying: '复制中…',
  copied: '已复制',
  failed: '重试复制',
};
let scriptRequest: Promise<string> | undefined;

function loadBangumiProxyScript() {
  scriptRequest ??= fetch(SCRIPT_URL)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const script = await response.text();
      if (!script.trim()) throw new Error('Bangumi Workers 脚本为空');

      return script;
    })
    .catch((error) => {
      scriptRequest = undefined;
      // eslint-disable-next-line no-console
      console.error('加载 Bangumi Workers 脚本失败:', error);
      throw error;
    });

  return scriptRequest;
}

async function copyPendingScript(request: Promise<string>) {
  const clipboard = navigator.clipboard;
  if (!clipboard?.write || typeof ClipboardItem !== 'function') {
    const script = await request;
    await clipboard.writeText(script);
    return;
  }

  // 在等待脚本前调用 write，保留点击事件的用户激活。
  const content = request.then(
    (script) => new Blob([script], { type: 'text/plain' })
  );
  const write = async () =>
    clipboard.write([new ClipboardItem({ 'text/plain': content })]);
  await Promise.all([content, write()]);
}

export function useBangumiProxyScript() {
  const [script, setScript] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [copyStatus, setCopyStatus] =
    useState<keyof typeof COPY_LABELS>('idle');
  const copyInProgress = useRef(false);

  const loadScript = () => {
    setLoadFailed(false);
    const request = loadBangumiProxyScript();
    void request.then(setScript, () => setLoadFailed(true));
    return request;
  };

  const handleToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.open && !script) void loadScript();
  };

  useEffect(() => {
    if (copyStatus !== 'copied') return;

    const timeout = setTimeout(() => setCopyStatus('idle'), 2000);
    return () => clearTimeout(timeout);
  }, [copyStatus]);

  const copyScript = async () => {
    if (copyInProgress.current) return false;

    copyInProgress.current = true;
    setCopyStatus('copying');
    try {
      if (script) {
        await navigator.clipboard.writeText(script);
      } else {
        await copyPendingScript(loadScript());
      }
      setCopyStatus('copied');
      return true;
    } catch (error) {
      setCopyStatus('failed');
      throw error;
    } finally {
      copyInProgress.current = false;
    }
  };

  const preview =
    script ||
    (loadFailed
      ? '脚本加载失败，可点击复制或重新展开重试。'
      : `正在加载 ${SCRIPT_URL} ...`);

  return {
    preview,
    handleToggle,
    copyScript,
    copyLabel: COPY_LABELS[copyStatus],
  };
}
