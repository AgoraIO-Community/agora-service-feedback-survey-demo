'use client';
import type { ReactNode } from 'react';

export function QuickstartConversationLayout({
  statusPanel,
  transcriptPanel,
  controls,
  audio,
  feedback,
}: {
  statusPanel: ReactNode;
  transcriptPanel: ReactNode;
  controls: ReactNode;
  audio: ReactNode;
  feedback?: ReactNode;
}) {
  return (
    <>
      <section className="demo-session" aria-label="Voice conversation">
        <div className="demo-session-heading">
          <h2>Conversation</h2>
          {statusPanel}
        </div>
        <div className="demo-session-feedback">{feedback}</div>
        <div className="demo-transcript-host">{transcriptPanel}</div>
        {audio}
      </section>
      <div className="demo-dock-host">{controls}</div>
    </>
  );
}
