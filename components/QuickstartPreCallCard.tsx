'use client';

import Image from 'next/image';
import { AudioLines, Loader2, PencilLine } from 'lucide-react';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';
import { UseCaseRequestLink } from './DemoFeedback';
import { RatingFace } from './RatingFace';
import type { ScenarioPresentation } from '@/lib/presentation';
import definition from '@/lib/survey-definition.json';

const rating = definition.questions.find(question => question.id === 'rating' && question.kind === 'rating');

// The production overlay instruments this shared pre-call action.
export function PreCallBuildButton({ onBuild }: { onBuild: React.MouseEventHandler<HTMLButtonElement> }) {
  return <Button variant="ghost" onClick={onBuild}>Build Now</Button>;
}

export function QuickstartPreCallCard({
  scenario,
  isLoading,
  disabled = false,
  error,
  onStart,
  onBuild,
  onRequestUseCase,
  onText,
}: {
  scenario: ScenarioPresentation;
  isLoading: boolean;
  disabled?: boolean;
  error: string | null;
  onStart: () => void;
  onRequestUseCase: () => void;
  onBuild: React.MouseEventHandler<HTMLButtonElement>;
  onText: (rating?: number) => void;
}) {
  const unavailable = isLoading || disabled;
  return (
    <section className="survey-intro">
      <div className="survey-hero">
        <div className="survey-copy">
          <h2>{scenario.name}</h2>
          <p>{scenario.summary}</p>
          <div className="survey-entry-actions">
            <Button size="lg" disabled={unavailable} aria-busy={isLoading} onClick={onStart}>
              {isLoading ? <Loader2 className="animate-spin" /> : <AudioLines />}
              {isLoading ? 'Connecting…' : scenario.startLabel}
            </Button>
            <Button size="lg" variant="outline" disabled={unavailable} onClick={() => onText()}>
              <PencilLine />Answer in writing
            </Button>
            <PreCallBuildButton onBuild={onBuild} />
          </div>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <div className="survey-portrait" aria-hidden="true">
          <Image src="/survey-guide.webp" alt="" width={848} height={848} preload />
        </div>
      </div>
      {rating?.choices?.length === 5 && (
        <section className="survey-quick-rating" aria-labelledby="rating-prompt">
          <h3 id="rating-prompt">{rating.label}</h3>
          <div className="survey-scale">
            {rating.choices.map((choice, index) => (
              <button key={choice} type="button" aria-label={choice} disabled={unavailable} onClick={() => onText(index + 1)}>
                <RatingFace score={index + 1} label={choice} />
              </button>
            ))}
          </div>
        </section>
      )}
      <UseCaseRequestLink onOpen={onRequestUseCase} />
    </section>
  );
}
