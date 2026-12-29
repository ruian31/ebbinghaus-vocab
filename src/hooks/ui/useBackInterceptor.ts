import { useEffect, useRef } from 'react';
import {
  registerBackInterceptor,
  type BackInterceptorHandler,
} from '../../lib/ui/backInterceptor';

/**
 * 在弹窗、弹层或弹窗内子视图打开时注册返回键关闭回调。
 * 采用 LIFO 栈顺序，越晚打开的浮层越优先响应 Android 返回键。
 */
export function useBackInterceptor(active: boolean, onBack: BackInterceptorHandler): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    return registerBackInterceptor(() => onBackRef.current());
  }, [active]);
}
