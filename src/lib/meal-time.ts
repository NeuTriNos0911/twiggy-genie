export type MealTimePeriod = "breakfast" | "lunch" | "evening_snack" | "dinner" | "late_night";

export interface MealTimeContext {
  period: MealTimePeriod;
  label: string;
  suggestionHint: string;
  recommendedCuisines: string[];
  starterPrompts: string[];
}

/**
 * Computes a deterministic meal-time context using the caller's local timezone (defaults to IST).
 * Grounded purely in dataset cuisines and never invents weather, real-time hours, or dietary facts.
 */
export function getMealTimeContext(
  now: Date = new Date(),
  timeZone: string = "Asia/Kolkata",
): MealTimeContext {
  let hour: number;
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hour12: false,
    }).format(now);
    hour = Number.parseInt(hourStr, 10) % 24;
  } catch {
    hour = now.getHours();
  }

  if (hour >= 6 && hour < 11) {
    return {
      period: "breakfast",
      label: "Morning / Breakfast",
      suggestionHint:
        "Light breakfast classics like South Indian tiffin, dosa, or cafe items fit well.",
      recommendedCuisines: ["South Indian", "Cafe", "Healthy"],
      starterPrompts: [
        "Find a light South Indian breakfast under ₹250",
        "Show healthy breakfast dishes near me",
        "Bhai kuch quick dosa ya cafe item dikhao",
      ],
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      period: "lunch",
      label: "Afternoon / Lunch",
      suggestionHint: "Full meals, thalis, bowls, or biryanis suit midday lunch orders.",
      recommendedCuisines: ["North Indian", "Biryani", "South Indian", "Healthy"],
      starterPrompts: [
        "Find me something spicy under ₹300 within 30 min",
        "Show North Indian lunch options in my city",
        "Bhai lunch ke liye veg biryani ya meal dikhao",
      ],
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      period: "evening_snack",
      label: "Evening Snack / Chai Time",
      suggestionHint: "Quick street food, chaat, cafe snacks, or desserts fit well.",
      recommendedCuisines: ["Street Food", "Fast Food", "Cafe", "Desserts"],
      starterPrompts: [
        "Suggest quick evening snacks under ₹200",
        "Show cafe or street food items near me",
        "Halka snack dikhao, 250 ke andar",
      ],
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      period: "dinner",
      label: "Evening / Dinner",
      suggestionHint:
        "Hearty curries, North/South Indian combos, Chinese bowls, or biryanis fit dinner.",
      recommendedCuisines: ["North Indian", "Chinese", "Biryani", "South Indian"],
      starterPrompts: [
        "Bhai kuch spicy veg order karna hai, 300 ke andar",
        "Show dinner options within 30 minutes",
        "Order masala dosa and preview my cart",
      ],
    };
  }
  return {
    period: "late_night",
    label: "Late Night",
    suggestionHint: "Fast, open restaurants with quick-prep items suit late-night cravings.",
    recommendedCuisines: ["Fast Food", "Chinese", "Biryani", "Street Food"],
    starterPrompts: [
      "Find open fast food options within 30 min",
      "Show quick dinner bowls under ₹350",
      "Track my latest order",
    ],
  };
}
