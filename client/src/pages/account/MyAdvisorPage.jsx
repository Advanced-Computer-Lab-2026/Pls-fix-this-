// Req 15: an advising student sees their assigned advisor and how to reach them
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { EmptyState, Notice, Panel, Skeleton } from '../../components/ui';
import './account.css';

export function MyAdvisorPage() {
  const { data, error } = useLoad(() => api.get('/advisors/mine').then((d) => d.data), []);
  const advisor = data?.assignedAdvisor;

  return (
    <>
      <PageHeader title="My advisor" subtitle="Who builds and reviews your schedule with you." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel>
        {!data && !error ? (
          <Skeleton width="40%" />
        ) : advisor ? (
          <div className="inline-between">
            <div className="profile-head">
              <span className="profile-avatar" aria-hidden="true">
                {advisor.fullName
                  .split(/\s+/)
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <div className="stack-xs">
                <h2 className="text-title2">{advisor.fullName}</h2>
                <span className="text-callout text-secondary">{advisor.gucEmail}</span>
              </div>
            </div>
            <a className="btn btn-primary btn-md" href={`mailto:${advisor.gucEmail}`}>
              Email your advisor
            </a>
          </div>
        ) : (
          data && (
            <EmptyState icon="advisor" title="No advisor yet">
              A coordinator assigns one to you. You’ll get a notification when it happens.
            </EmptyState>
          )
        )}
      </Panel>
    </>
  );
}
