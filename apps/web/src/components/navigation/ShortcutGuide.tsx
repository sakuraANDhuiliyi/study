import { Modal } from 'antd';
import { useAuth } from '../../auth';
import { shortcutGroups } from './shortcuts';

export function ShortcutGuide({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  return (
    <Modal
      title="快捷键指南"
      open
      footer={null}
      onCancel={onClose}
      focusTriggerAfterClose={false}
      width={490}
      className="shortcut-guide"
    >
      <div className="shortcut-guide-groups" tabIndex={0} role="region" aria-label="当前可用快捷键">
        {shortcutGroups(user).map((group) => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            <dl>
              {group.rows.map(([keys, action]) => (
                <div key={action}>
                  <dt>{action}</dt>
                  <dd>
                    <kbd>{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
