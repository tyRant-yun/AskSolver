// Only labels and editable drafts. Evidence checks, eligibility, and limits belong in suggestedPrompts.
export function englishSuggestion(
  id: string,
  x: {
    board: string;
    combo?: string;
    hand?: string;
    mixed: boolean;
    pair?: readonly [string, string];
    next: string;
  },
): [string, string] {
  const here = "On " + x.board + " on this line, ";
  switch (id) {
    case "confirm-spot":
      return [
        "Confirm this spot",
        "I've selected the cards. Confirm positions, preflop action, both ranges, the pot and effective stack before analyzing this spot.",
      ];
    case "choose-range":
      return [
        "How should I set the ranges?",
        "What ranges make sense for this hand? Ask me for any missing preflop details first.",
      ];
    case "next-study":
      return [
        "What should I study next?",
        "What should I investigate next to check that explanation?",
      ];
    case "limits":
      return [
        "When does that conclusion hold?",
        "What assumptions does that conclusion depend on, and when would we need to test it again?",
      ];
    case "find-study":
      return [
        "Choose a saved hand",
        "Which local studies are available? List them and let me pick one.",
      ];
    case "size-theory":
      return [
        "How do I choose a bet size?",
        "Why use different postflop bet sizes? Explain how board texture and both ranges affect the choice.",
      ];
    case "mix-theory":
      return [
        "Why mix actions?",
        "Why might the same hand sometimes bet and sometimes check? Explain the poker reasoning.",
      ];
    case "verify-node":
      return [
        "Check this spot first",
        "Check the board, both ranges, and the action line at this node. What data can we actually analyze?",
      ];
    case "study-path":
      return [
        "Where should I start?",
        "Where should I start studying this spot? Tell me if any data is missing.",
      ];
    case "chance-pair":
      return [
        "Compare these two runouts",
        "Why do " +
          x.pair?.[0] +
          " and " +
          x.pair?.[1] +
          " have different deal probabilities on this line? How do both players' reach ranges affect them?",
      ];
    case "second-barrel":
    case "bet-candidates":
      return [
        id === "second-barrel" ? "Which hands barrel the turn?" : "Which hands should bet?",
        here + "look at the whole range. Which hands should bet? Compare betting frequencies within hand groups and explain one example.",
      ];
    case "combo-motive":
      return [
        x.mixed
          ? "Why does " + x.combo + " mix?"
          : "Why play " + x.combo + " this way?",
        here +
          "why does " +
          x.combo +
          (x.mixed ? " mix these actions?" : " mainly take this action?"),
      ];
    case "combo-ev":
      return [
        "How close are the action EVs?",
        "With " +
          x.combo +
          ", how far apart are the action EVs? Do similar EVs alone justify playing only one action?",
      ];
    case "size-roles":
      return [
        "What are the different sizes for?",
        here +
          "what roles do small and large bets play? Which hands prefer each size?",
      ];
    case "check-bet":
      return [
        "Which hands prefer checking?",
        here + "which hands prefer checking and which prefer betting? Why?",
      ];
    case "action-motive":
      return [
        "Why use this mix of actions?",
        here +
          "why does the acting player use this mix? Which hand classes matter most?",
      ];
    case "suit-compare":
      return [
        "Compare suits within this hand class",
        "How do different " +
          x.hand +
          " combos play at this node? How do blockers and backdoor draws affect the choice?",
      ];
    case "next-street":
      return [
        "Which " + x.next + " cards matter?",
        "If this line continues to the " +
          x.next +
          ", which cards change each player's strategy? Check that this archive contains the next street first.",
      ];
    case "check-context":
      return [
        "What else can I study here?",
        "What data is available at this node? Suggest a useful question to investigate next.",
      ];
    default:
      throw new Error("Missing English prompt: " + id);
  }
}
