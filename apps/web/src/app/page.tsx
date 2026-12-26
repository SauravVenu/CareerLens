'use client';


import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Choice = "nah" | "mid" | "love";
type AnimDirection = "" | "anim-left" | "anim-right" | "anim-up";

interface CareerOutcome {
  title: string;
  fit: string;
  note: string;
  nextStep: string;
}

interface PreviewCard {
  tag: string;
  title: string;
  desc: string;
  img: string;
  alt: string;
  career: CareerOutcome;
}

interface HeroSnapshot {
  img: string;
  alt: string;
  caption: string;
}

const SCORE_MAP: Record<Choice, number> = {
  love: 3,
  mid: 2,
  nah: 1,
};

const HERO_SNAPSHOTS: HeroSnapshot[] = [
  {
    img: "/images/student-robotics.jpg",
    alt: "Student building a small robot and circuit board prototype",
    caption: "Building prototypes",
  },
  {
    img: "/images/students-campus.jpg",
    alt: "College students talking together on campus",
    caption: "Campus & peers",
  },
  {
    img: "/images/product-design.jpg",
    alt: "Young designer sketching product layouts at a sunlit desk",
    caption: "Product & design",
  },
];

const CARDS: PreviewCard[] = [
  {
    tag: "Engineering & Automation",
    title: "Would you enjoy troubleshooting an automated sensor system?",
    desc: "Assemble, test, and calibrate hardware prototypes to solve practical problems.",
    img: "/images/electronics-engineering.jpg",
    alt: "Student repairing electronics on a wooden workbench",
    career: {
      title: "Embedded & Robotics Engineer",
      fit: "Strong hands-on potential",
      note: "Enjoy bringing ideas to life? Explore how electronics, sensors, and robotics come together to solve real-world problems.",
      nextStep: "Start with basic electronics, C/C++, and beginner-friendly robotics projects.",
    },
  },
  {
    tag: "Data & Analytics",
    title: "Would you enjoy finding patterns in messy real-world data?",
    desc: "Explore charts, spot trends, and turn raw numbers into clear decisions.",
    img: "/images/data-analytics.jpg",
    alt: "Student analyzing charts and graphs on a laptop in a library",
    career: {
      title: "Data Analyst",
      fit: "Strong analytical potential",
      note: "Love finding patterns and making sense of information? Data analytics could be an exciting path to explore.",
      nextStep: "Build your skills in spreadsheets, SQL, and basic statistics.",
    },
  },
  {
    tag: "Software Engineering",
    title: "Would you enjoy building and shipping software tools from scratch?",
    desc: "Write clean logic, debug tricky problems, and turn ideas into working apps.",
    img: "/images/software-development.jpg",
    alt: "Student writing code on a laptop by a window",
    career: {
      title: "Software Developer",
      fit: "Strong problem-solving potential",
      note: "Interested in creating apps, websites, and digital tools? Software development could turn your curiosity into practical skills.",
      nextStep: "Learn Python or JavaScript and build a few small projects.",
    },
  },
];

export default function Home() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [picks, setPicks] = useState<Choice[]>([]);
  const [animClass, setAnimClass] = useState<AnimDirection>("");
  const [toastMessage, setToastMessage] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const cardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (cardTimerRef.current) clearTimeout(cardTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const isComplete = currentIndex >= CARDS.length;
  const currentCard = isComplete ? null : CARDS[currentIndex];

  const rankedResults = isComplete
    ? CARDS.map((card, index) => ({
        ...card.career,
        score: SCORE_MAP[picks[index]] ?? 1,
        choice: picks[index],
      })).sort((a, b) => b.score - a.score)
    : [];

  const resultSummary =
    "Based on your sample choices, here are three career paths worth exploring. These are examples, not final recommendations.";

  function handleChoice(choice: Choice) {
    if (animClass !== "" || isComplete) return;

    const nextAnim: AnimDirection =
      choice === "nah" ? "anim-left" : choice === "love" ? "anim-right" : "anim-up";
    setAnimClass(nextAnim);

    cardTimerRef.current = setTimeout(() => {
      setPicks((prev) => [...prev, choice]);
      setCurrentIndex((prev) => prev + 1);
      setAnimClass("");
      cardTimerRef.current = null;
    }, 200);
  }

  function handleReplay() {
    if (cardTimerRef.current) {
      clearTimeout(cardTimerRef.current);
      cardTimerRef.current = null;
    }
    setCurrentIndex(0);
    setPicks([]);
    setAnimClass("");
  }

  function showToast(message: string) {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    setToastVisible(true);
    toastTimerRef.current = setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 2600);
  }

  function handleLoginClick(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    showToast("Connect this link to your Next.js /login route.");
  }

  return (
    <>
      {/* SECTION 1: NAVIGATION */}
      <header className="site-header">
        <div className="container nav-inner">
          <a href="#" className="brand">
            Career<span>Lens</span>
          </a>
          <nav className="nav-links" aria-label="Primary">
            <a href="#how-it-works" className="nav-link hide-sm">
              How it works
            </a>
            <a href="#login" className="nav-link" onClick={handleLoginClick}>
              Log in
            </a>
            <a href="#preview" className="btn btn-primary">
              Find my options
            </a>
          </nav>
        </div>
      </header>

      {/* SECTION 2: HERO */}
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <h1>Unsure what comes after 10th or 12th?</h1>
            <p className="hero-sub">
              CareerLens turns your subjects, skills, and real interests into honest career options and a practical next-step plan. No aptitude exams, no pressure.
            </p>
            <div className="hero-actions">
              <a href="#preview" className="btn btn-dark">
                Find my options
              </a>
              <span className="hero-note">Takes ~10 minutes &middot; Built for students</span>
            </div>
          </div>

          <div className="polaroid-stage" aria-label="Student exploration snapshots">
            {HERO_SNAPSHOTS.map((snapshot) => (
              <figure className="polaroid" key={snapshot.caption}>
                <div className="polaroid-img-wrap">
                  <Image src={snapshot.img} alt={snapshot.alt} width={600} height={600} sizes="(max-width: 600px) 30vw, (max-width: 900px) 25vw, 220px" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </div>
                <figcaption className="polaroid-caption">{snapshot.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 3: INTERACTIVE PRODUCT PREVIEW */}
      <section className="preview-section" id="preview">
        <div className="container">
          <div className="section-header">
            <div>
              <span className="eyebrow">Sample preview</span>
              <h2>Try 3 quick cards. See what comes out.</h2>
            </div>
            <p className="section-hint">
              A short fictional example of how CareerLens turns your reactions into clear direction.
            </p>
          </div>

          <div className="deck-board">
            <div className="deck-top">
              <span className="deck-status">
                {isComplete ? (
                  <>Sample output &middot; Fictional example</>
                ) : (
                  <>
                    Card {currentIndex + 1} of {CARDS.length} &middot; No right or wrong answers
                  </>
                )}
              </span>
              <div className="deck-dots" aria-hidden="true">
                {CARDS.map((card, index) => {
                  const dotClass =
                    isComplete || index < currentIndex
                      ? "dot done"
                      : index === currentIndex
                        ? "dot active"
                        : "dot";
                  return <span className={dotClass} key={card.tag} />;
                })}
              </div>
            </div>

            {currentCard ? (
              <div>
                <div className="card-stack-wrap">
                  <div className="card-bg-layer card-bg-1" />
                  <div className="card-bg-layer card-bg-2" />
                  <article className={animClass ? `quiz-card ${animClass}` : "quiz-card"}>
                    <div>
                      <span className="card-tag">{currentCard.tag}</span>
                      <h3>{currentCard.title}</h3>
                      <p>{currentCard.desc}</p>
                    </div>
                    <div className="card-media">
                      <Image src={currentCard.img} alt={currentCard.alt} width={600} height={600} sizes="(max-width: 600px) 80vw, 260px" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    </div>
                  </article>
                </div>

                <div className="choice-row">
                  <button
                    type="button"
                    className="choice-btn choice-nah"
                    disabled={animClass !== ""}
                    onClick={() => handleChoice("nah")}
                  >
                    Nah
                  </button>
                  <button
                    type="button"
                    className="choice-btn choice-mid"
                    disabled={animClass !== ""}
                    onClick={() => handleChoice("mid")}
                  >
                    Not sure
                  </button>
                  <button
                    type="button"
                    className="choice-btn choice-love"
                    disabled={animClass !== ""}
                    onClick={() => handleChoice("love")}
                  >
                    Love it
                  </button>
                </div>
              </div>
            ) : (
              <div className="result-panel visible">
                <div className="result-header">
                  <div>
                    <h3>Your Career Directions</h3>
                    <p>{resultSummary}</p>
                  </div>
                  <button type="button" className="btn btn-white" onClick={handleReplay}>
                    Try again
                  </button>
                </div>

                <div className="result-list">
                  {rankedResults.map((item) => {
                    const badge =
                      item.choice === "love"
                        ? item.fit
                        : item.choice === "mid"
                          ? "Worth exploring"
                          : "Lower priority for now";
                    return (
                      <div className="result-item" key={item.title}>
                        <div className="result-fit">{badge}</div>
                        <h4>{item.title}</h4>
                        <p>{item.note}</p>
                        <p style={{ marginTop: "8px" }}>
                          <strong>Your next step:</strong> {item.nextStep}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <p className="result-footnote">
                  <strong>This is a fictional example</strong> of how CareerLens works. Your actual career exploration would also consider your academic interests, existing skills, goals, and challenges. We help you discover possibilities and understand what to work on next — not promise you one perfect career.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SECTION 4: HOW IT WORKS */}
      <section className="how-section" id="how-it-works">
        <div className="container">
          <span className="eyebrow">How it works</span>
          <h2>Three steps, zero guesswork.</h2>

          <div className="how-grid">
            <div className="how-step">
              <span className="step-num">01</span>
              <h3>Tell us about yourself</h3>
              <p>
                Share your subjects, current skills, what you enjoy, and what feels difficult right now—no exam required.
              </p>
            </div>
            <div className="how-step">
              <span className="step-num">02</span>
              <h3>Explore your options</h3>
              <p>
                Play a few quick interest cards and see realistic career matches with honest reasons and missing skills.
              </p>
            </div>
            <div className="how-step">
              <span className="step-num">03</span>
              <h3>See what to learn next</h3>
              <p>
                Leave with a clear, one-time roadmap and a parent-friendly summary you can revisit anytime.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 5: FINAL CTA & FOOTER */}
      <section className="cta-section">
        <div className="container">
          <h2>You don&rsquo;t need your whole life figured out today.</h2>
          <p>
            Start with an honest look at what fits you right now, and decide your next step at your own pace.
          </p>
          <a href="#preview" className="btn btn-dark">
            Find my options
          </a>
        </div>
      </section>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            <strong>CareerLens</strong> &middot; Built by two college students for students.
          </span>
          <span>Suggestions are guidance, not final decisions.</span>
        </div>
      </footer>

      <div className={toastVisible ? "toast show" : "toast"} role="status" aria-live="polite">
        {toastMessage}
      </div>
    </>
  );
}
