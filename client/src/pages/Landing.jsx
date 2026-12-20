import { Link } from 'react-router-dom';
import LiveStatus from '../components/LiveStatus.jsx';
import {
  BookOpen,
  ChefHat,
  HelpCircle,
  Languages,
  Mic,
  Share2,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { LANGUAGES } from '../lib/languages.js';

const bars = [10, 18, 28, 16, 34, 44, 26, 38, 22, 14, 30, 42, 20, 12, 26, 36, 18, 10];

function HeroCard() {
  return (
    <div className="relative mx-auto w-full max-w-sm">
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-leaf-100 via-cream-100 to-saffron-100 opacity-80 blur-2xl" />
      <div className="card animate-fade-up p-5 shadow-lift">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-leaf-600 text-cream-50">
            <Volume2 className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Paati’s voice</p>
            <div className="mt-1.5 flex h-8 items-center gap-[3px]" aria-hidden="true">
              {bars.map((h, n) => (
                <span key={n} className="w-[3px] rounded-full bg-leaf-400" style={{ height: `${h}px`, opacity: n < 11 ? 1 : 0.35 }} />
              ))}
            </div>
          </div>
          <span className="text-xs tabular-nums text-ink-faint">0:48</span>
        </div>

        <div className="mt-5 border-t border-cream-300/70 pt-4">
          <p className="eyebrow">Recipe</p>
          <p className="mt-1 font-display text-2xl">Tomato rasam</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            <li className="flex justify-between"><span>Oil</span><span className="font-semibold">2 spoons</span></li>
            <li className="flex justify-between"><span>Mustard seeds</span><span className="font-semibold">1 teaspoon</span></li>
            <li className="flex items-center justify-between">
              <span>Curry leaves</span>
              <span className="chip bg-saffron-100 text-saffron-700"><HelpCircle className="h-3 w-3" /> Amount not given</span>
            </li>
          </ul>
          <div className="mt-4 rounded-2xl bg-saffron-100/70 p-3 text-sm text-saffron-700">
            <strong className="font-semibold">Question:</strong> How much curry leaves is used?
          </div>
        </div>
      </div>
    </div>
  );
}

const steps = [
  { icon: Mic, title: 'Record', body: 'Press the microphone and let them talk, the way they always do. Or upload a recording you already have.' },
  { icon: Sparkles, title: 'Structure', body: 'Words become a title, ingredients, amounts and numbered steps, exactly as spoken.' },
  { icon: HelpCircle, title: 'Clarify', body: 'Anything missing or vague turns into a question for you. Nothing is made up.' },
  { icon: BookOpen, title: 'Keep', body: 'Save it to your family cookbook with the original voice attached, then cook from it hands-free.' },
];

const features = [
  { icon: Volume2, title: 'Their voice, preserved', body: 'The original recording is stored with the recipe, so you can always hear how it was told.' },
  { icon: HelpCircle, title: 'Honest about gaps', body: '“A little”, “until it smells right”: flagged as unclear, with a question, never silently turned into a number.' },
  { icon: ChefHat, title: 'Hands-free cooking', body: 'Big next, back and repeat buttons, a step timer, read-aloud and spoken commands, with the screen kept awake.' },
  { icon: Languages, title: 'Five languages', body: 'Tamil, English, Hindi, Telugu and Malayalam. Choose the language spoken and the language you want the recipe in. The app shows which languages have actually been tested.' },
  { icon: Share2, title: 'Share the recipe', body: 'Send the recipe as text, or download it. Family sharing links arrive with the cloud connection.' },
  { icon: BookOpen, title: 'A cookbook that grows', body: 'Search by dish, person or ingredient. Every recipe keeps who told it.' },
];

export default function Landing() {
  return (
    <div>
      {/* hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-10 sm:px-6 md:grid-cols-2 md:pb-24 md:pt-20">
        <div>
          <p className="eyebrow">Family recipes, in their own voice</p>
          <h1 className="mt-3 text-[2.6rem] font-semibold leading-[1.05] sm:text-6xl">
            Cook the way <em className="not-italic text-leaf-600">she</em> did.
            <br />
            Keep it forever.
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-relaxed text-ink-soft">
            Some recipes were never written down. They live in a grandmother’s hands and in words like <em>andaaz se</em>: by
            estimate. Record her in her own language, and Andaaz Se turns it into a recipe you can cook from, without losing her voice
            or inventing a single measurement.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/record" className="btn-primary !min-h-[52px] !px-7 text-base shadow-lift">
              <Mic className="h-5 w-5" /> Record a recipe
            </Link>
            <Link to="/cookbook" className="btn-ghost !min-h-[52px] !px-7 text-base">
              <BookOpen className="h-5 w-5" /> Open cookbook
            </Link>
          </div>
          <div className="mt-8 flex flex-wrap gap-2" aria-label="Supported spoken languages">
            {LANGUAGES.map((l) => (
              <span key={l.code} className="chip bg-white/80 px-3 py-1.5 text-[13px] text-ink-soft ring-1 ring-cream-300">
                {l.native}
              </span>
            ))}
          </div>
        </div>
        <HeroCard />
      </section>

      {/* how it works */}
      <section className="border-y border-cream-300/60 bg-white/50 py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-2 max-w-xl text-3xl sm:text-4xl">From a kitchen conversation to a recipe card</h2>
          <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(({ icon: Icon, title, body }, n) => (
              <li key={title} className="card p-6">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-leaf-100 text-leaf-700">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="font-display text-3xl text-cream-400">{n + 1}</span>
                </div>
                <h3 className="mt-4 text-xl">{title}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-ink-soft">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* features */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
        <p className="eyebrow">Made for real kitchens</p>
        <h2 className="mt-2 max-w-2xl text-3xl sm:text-4xl">Built around how recipes are actually passed down</h2>
        <div className="mt-10 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-4">
              <span className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-leaf-100 text-leaf-700">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <div>
                <h3 className="font-sans text-[17px] font-bold">{title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-ink-soft">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* honest, live status */}
      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <LiveStatus />
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-4xl px-4 pb-24 text-center sm:px-6">
        <h2 className="text-3xl sm:text-5xl">Whose recipe will you save first?</h2>
        <p className="mx-auto mt-3 max-w-md text-ink-soft">It takes two minutes and a phone. The kitchen can stay as it is.</p>
        <Link to="/record" className="btn-primary mt-7 !min-h-[52px] !px-8 text-base shadow-lift">
          <Mic className="h-5 w-5" /> Start recording
        </Link>
      </section>
    </div>
  );
}
