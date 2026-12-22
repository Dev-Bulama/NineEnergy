import { useBlocks } from '../../lib/queries.js';
import Hero from '../../components/landing/Hero.jsx';
import { HeroSlider } from '../../components/content/Banners.jsx';
import ServiceCards from '../../components/landing/ServiceCards.jsx';
import TrustBar from '../../components/landing/TrustBar.jsx';
import StepsStrip from '../../components/landing/StepsStrip.jsx';
import WhyChoose from '../../components/landing/WhyChoose.jsx';
import Testimonials from '../../components/landing/Testimonials.jsx';
import ReviewsSection from '../../components/reviews/ReviewsSection.jsx';
import { Skeleton } from '../../components/ui/index.js';
import ErrorState from '../../components/public/ErrorState.jsx';

function LandingSkeleton() {
  return (
    <div
      className="mx-auto max-w-[1440px] px-4 py-12 sm:px-6 lg:px-20"
      aria-busy="true"
      aria-label="Loading"
    >
      <Skeleton className="h-8 w-56" rounded="rounded-full" />
      <Skeleton className="mt-6 h-16 w-full max-w-2xl" />
      <Skeleton className="mt-3 h-16 w-full max-w-xl" />
      <Skeleton className="mt-6 h-6 w-full max-w-lg" />
      <div className="mt-12 grid grid-cols-2 gap-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20" rounded="rounded-card" />
        ))}
      </div>
    </div>
  );
}

export default function Landing() {
  const { data, isPending, isError, refetch } = useBlocks('landing');
  if (isPending) return <LandingSkeleton />;
  if (isError) return <ErrorState onRetry={refetch} />;
  const style = data.hero?.style === 'B' ? 'B' : 'A';
  return (
    <>
      {data.hero && <Hero content={data.hero} />}
      <ServiceCards items={data.services} heroStyle={style} />
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-20">
        <HeroSlider
          placement="landing"
          className="mt-10 lg:mt-14 aspect-[4/5] sm:aspect-[2/1] lg:aspect-[16/6]"
        />
      </div>
      <TrustBar content={data.trust} />
      <StepsStrip content={data.steps} />
      <WhyChoose content={data.why} />
      <Testimonials content={data.testimonials} />
      <ReviewsSection />
    </>
  );
}
