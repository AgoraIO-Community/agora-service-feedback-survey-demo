import Image from 'next/image';

export function RatingFace({ score, label }: { score: number; label: string }) {
  return (
    <>
      <Image src={`/rating-${score}.webp`} alt="" width={64} height={64} />
      <span className="survey-label">{label === 'Neither satisfied nor dissatisfied' ? 'Neutral' : label}</span>
      <span className="survey-score">{score}</span>
    </>
  );
}
