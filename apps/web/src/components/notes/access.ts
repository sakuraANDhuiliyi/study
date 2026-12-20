import type { User } from '../../api';

export function noteAccess(user: Pick<User, 'role' | 'permissions' | 'accountMode' | 'features'>) {
  const personal = user.accountMode === 'PERSONAL';
  const learner = user.role === 'STUDENT' && user.permissions.includes('learning.use');
  const administrator = ['ADMIN', 'SUPER_ADMIN'].includes(user.role);
  const lessons = !personal && user.permissions.includes(administrator ? 'course.admin' : 'course.read');
  return {
    standalone: learner || (user.role === 'TEACHER' && lessons),
    lessons,
    records: personal && learner && user.features?.practice !== false,
  };
}
