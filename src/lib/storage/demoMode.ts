/**
 * 视频录制 / 演示模式 URL 参数解析工具（纯函数，便于测试与跨端复用）
 */

export function hasDemoQueryParam(search: string): boolean {
  const params = new URLSearchParams(search || '');
  const raw = (params.get('demo') || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes';
}

export function stripDemoQueryParam(
  pathname: string,
  search: string,
  hash = ''
): { url: string; stripped: boolean } {
  const params = new URLSearchParams(search || '');
  if (!params.has('demo')) {
    return {
      url: `${pathname}${search}${hash}`,
      stripped: false,
    };
  }
  params.delete('demo');
  const nextSearch = params.toString() ? `?${params.toString()}` : '';
  return {
    url: `${pathname}${nextSearch}${hash}`,
    stripped: true,
  };
}
