import type { ReactNode } from 'react';
import { Pagination } from 'antd';
import { EmptyState } from '../../components/shared';
import './study-lists.css';

type Props = {
  label: string;
  total: number;
  page: number;
  pageSize: number;
  onChange: (page: number) => void;
  children: ReactNode[];
};
export function AssessmentCards({ label, total, page, pageSize, onChange, children }: Props) {
  return (
    <>
      {children.length ? (
        <ul aria-label={label} className="assessment-cards">
          {children}
        </ul>
      ) : (
        <EmptyState description="暂无数据" />
      )}
      <Pagination
        current={page}
        total={total}
        pageSize={pageSize}
        onChange={onChange}
        hideOnSinglePage
        showSizeChanger={false}
        size="small"
      />
    </>
  );
}
