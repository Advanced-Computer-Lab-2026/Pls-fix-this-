// The plan switch (extra feature): when a student has drifted off their accepted graduation plan,
// the top of both pages holds a two-way switch, "Accepted plan" | "Living plan", each side with the
// term it graduates in, so the two can be flipped between like two versions of the same plan.
// The thumb slides from one side to the other as the page changes (a view transition), and a dot
// marks the Living plan when it waits for someone: the student to choose, or the Advisor to look.
// On track, both plans are the same, so the student gets a "What if I fail a course?" button instead.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api.js";
import { useSession } from "../../session/SessionContext.jsx";
import { Icon } from "../../components/ui";
import { WhatIf, livingPlanPath } from "./LivingPlan.jsx";
import "./planSwitch.css";

// The last term that has courses: where graduation happens
const graduationTermOf = (terms) =>
  [...(terms ?? [])]
    .filter((t) => t.courses.length)
    .sort((a, b) => a.order - b.order)
    .at(-1)?.name ?? null;

// The last answer per student, so the page switched to shows the switch at once (and the thumb can
// slide into it) while a fresh copy loads
const cache = new Map();

function useRecovery(isStudent, studentId) {
  const path = isStudent
    ? "/plan-recovery/mine"
    : `/plan-recovery/students/${studentId}`;
  const [recovery, setRecovery] = useState(() => cache.get(path));
  useEffect(() => {
    let cancelled = false;
    api
      .get(path)
      .then((data) => {
        cache.set(path, data.recovery ?? null);
        if (!cancelled) setRecovery(data.recovery ?? null);
      })
      .catch(() => !cancelled && setRecovery(null));
    return () => {
      cancelled = true;
    };
  }, [path]);
  return recovery;
}

// current: 'accepted' or 'living', the page it sits on
export function PlanSwitch({ current, studentId, testId = "plan-switch" }) {
  const { user } = useSession();
  const isStudent = user?.role === "student";
  const recovery = useRecovery(isStudent, studentId);
  if (!recovery) return null;
  // On track: the two plans are the same, so the student gets the what-if instead (in a side sheet)
  if (recovery.status === "onTrack") {
    return isStudent && current === "accepted" ? (
      <WhatIf
        recovery={recovery}
        testId={testId}
        label="What if I fail a course?"
      />
    ) : null;
  }

  const acceptedTerm = graduationTermOf(recovery.original.terms);
  const livingTerm = graduationTermOf(recovery.projected.terms);
  const later = livingTerm !== acceptedTerm;
  const waiting = isStudent
    ? !recovery.savedAt
    : Boolean(recovery.savedAt && !recovery.acknowledgedAt);
  const sid = recovery.student.studentId;

  const sides = [
    {
      key: "accepted",
      to: isStudent
        ? "/my-graduation-plan"
        : `/graduation-plans/${recovery.graduationPlanId}`,
      icon: "graduation",
      label: "Accepted plan",
      caption: acceptedTerm ? `Graduates ${acceptedTerm}` : "As accepted",
    },
    {
      key: "living",
      to: livingPlanPath(isStudent, sid),
      icon: "replay",
      label: "Living plan",
      caption: livingTerm
        ? later
          ? `Graduates ${livingTerm}`
          : `Still ${livingTerm}`
        : "Your path",
      tone: later ? "is-late" : "is-good",
      waiting,
    },
  ];

  return (
    <nav className="ps" aria-label="Which plan" data-testid={testId}>
      {sides.map((side) => {
        const active = side.key === current;
        return (
          <Link
            key={side.key}
            to={side.to}
            viewTransition
            replace
            className={`ps-side${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
            data-testid={`${testId}-${side.key}`}
          >
            {active && <span className="ps-thumb" aria-hidden="true" />}
            <span className="ps-icon" aria-hidden="true">
              <Icon name={side.icon} size={16} />
            </span>
            <span className="ps-text">
              <span className="ps-label">
                {side.label}
                {side.waiting && (
                  <span
                    className="ps-dot"
                    title={
                      isStudent
                        ? "Waiting for your choice"
                        : "New path to look at"
                    }
                    data-testid={`${testId}-waiting`}
                  />
                )}
              </span>
              <span className={`ps-caption ${side.tone ?? ""}`}>
                {side.caption}
              </span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
