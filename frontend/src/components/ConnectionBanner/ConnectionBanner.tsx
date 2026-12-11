import React from "react";
import { useSession } from "../../context/SessionContext";
import "./ConnectionBanner.css";

const ConnectionBanner: React.FC = () => {
  const { connectionProblem } = useSession();
  if (!connectionProblem) return null;
  return (
    <div className="connection-banner" role="alert">
      <span>Can't reach the leaderboard. Check your connection.</span>
      <button type="button" className="connection-banner__retry" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
};

export default ConnectionBanner;
