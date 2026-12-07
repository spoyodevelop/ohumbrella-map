import styled from "@emotion/styled";
import * as Sentry from "@sentry/react";
import type { ReactNode } from "react";

// 렌더링 중 에러가 나면 흰 화면 대신 안내를 보여 주고, Sentry로 보낸다.
// Sentry가 꺼져 있으면(개발·로컬) 보내지 않고 안내만 보여 준다.
export function AppErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <Sentry.ErrorBoundary
      fallback={({ resetError }) => <ErrorFallback onRetry={resetError} />}
    >
      {children}
    </Sentry.ErrorBoundary>
  );
}

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  return (
    <Fallback role="alert">
      <h1>화면을 그리다 문제가 생겼어요</h1>
      <p>잠시 뒤에 다시 시도해 주세요. 문제가 계속되면 새로고침해 주세요.</p>
      <Actions>
        <button type="button" onClick={onRetry}>
          다시 시도
        </button>
        <button type="button" onClick={() => window.location.reload()}>
          새로고침
        </button>
      </Actions>
    </Fallback>
  );
}

const Fallback = styled.main`
  color: #19251e;
  width: min(100%, 720px);
  margin: 0 auto;
  padding: 64px 28px;
  box-sizing: border-box;

  h1 {
    margin: 0 0 16px;
    font-size: clamp(1.5rem, 4vw, 2.2rem);
    line-height: 1.2;
    letter-spacing: -0.04em;
    word-break: keep-all;
  }

  p {
    margin: 0 0 28px;
    color: #526052;
    line-height: 1.6;
    word-break: keep-all;
  }
`;

const Actions = styled.div`
  display: flex;
  gap: 10px;

  button {
    padding: 10px 18px;
    border: 1px solid #19251e;
    border-radius: 999px;
    background: transparent;
    color: #19251e;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  button:first-of-type {
    background: #19251e;
    color: #f7f6ed;
  }
`;
