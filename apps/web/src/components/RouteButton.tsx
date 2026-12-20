import { Button, type ButtonProps } from 'antd';
import { useHref, useLinkClickHandler, type To } from 'react-router-dom';

/** A router link with Ant Design button styling and native link behavior. */
export function RouteButton({
  to,
  ...props
}: Pick<ButtonProps, 'children' | 'icon' | 'size' | 'type'> & { to: To }) {
  const href = useHref(to);
  const onClick = useLinkClickHandler<HTMLElement>(to);
  return <Button {...props} href={href} onClick={onClick} />;
}
