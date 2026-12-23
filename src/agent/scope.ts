import type { UserReplyLanguage } from "@/agent/prompt";

export const OFF_TOPIC_REFUSAL_TEXT =
  "I'm Twiggy Genie, your food-ordering assistant. I can only help with searching Twiggy restaurants and menus, managing your cart, checking dietary and allergen safety, previewing/confirming orders, group orders, and tracking or cancelling deliveries. What would you like to eat today?";

export const OFF_TOPIC_REFUSAL_TEXT_HI =
  "मैं Twiggy Genie हूँ, आपका फ़ूड-ऑर्डरिंग असिस्टेंट। मैं केवल Twiggy रेस्टोरेंट और मेनू खोजने, आपका कार्ट संभालने, डाइट और एलर्जी सुरक्षा जांचने, ऑर्डर प्रीव्यू/कन्फ़र्म करने, ग्रुप ऑर्डर, और डिलीवरी ट्रैक या कैंसल करने में मदद कर सकता हूँ। आज आप क्या खाना पसंद करेंगे?";

export function getOffTopicRefusalText(lang: UserReplyLanguage = "english"): string {
  return lang === "hindi" ? OFF_TOPIC_REFUSAL_TEXT_HI : OFF_TOPIC_REFUSAL_TEXT;
}

export type OffTopicCategory = "coding" | "math_homework" | "creative_or_general";

export interface DomainScopeResult {
  inScope: boolean;
  category?: OffTopicCategory;
}

const FOOD_OR_COMMERCE_SIGNAL =
  /\b(food|eat|hungry|bhook|khana|meal|breakfast|lunch|dinner|snack|brunch|nashta|restaurant|menu|dish|order|cart|basket|checkout|preview|confirm|place|cancel|track|delivery|deliver|eta|mins?|minutes|price|budget|under|below|cheap|affordable|spicy|teekha|mild|sweet|veg|vegetarian|non[- ]?veg|jain|egg|eggetarian|allergen|allergy|allergic|peanut|moongfali|mungfali|dairy|milk|gluten|soy|soya|shellfish|prawn|crab|tree[- ]?nut|badam|kaju|biryani|dosa|idli|paneer|curry|rice|noodle|noodles|fried|pizza|burger|chaat|cake|dessert|sweets?|soup|salad|sandwich|coffee|tea|chai|drink|beverage|cuisine|north indian|south indian|chinese|continental|healthy|street food|fast food|cafe|bengaluru|bangalore|mumbai|delhi|hyderabad|chennai|pune|group|invite|usual|favorite|favourite|reorder|swiggy|twiggy|genie|dish_id|restaurant_id|swap|replace|remove|quantity|plate)\b|(?:खाना|भूख|ऑर्डर|तीखा|वेज|जैन|मूंगफली|सजेस्ट|सुझाव|मेनू|रेस्टोरेंट|डिश|बिरयानी|डोसा|पनीर|चाइनीज|मिठाई|नाश्ता|लंच|डिनर|कार्ट|कन्फर्म|कैंसल|ट्रैक|डिलीवरी|एलर्जी|चावल)/iu;

const CODING_PATTERN =
  /\b(python|javascript|typescript|java(?!\s*(?:chip|cafe))|c\+\+|c#|golang|rust|php|ruby|swift|kotlin|html|css|sql|react|nextjs|node\.?js|leetcode|dsa|regex|dockerfile|kubernetes|bash\s+script|shell\s+script|write (?:me )?(?:a |an )?(?:code|program|script|function|class|algorithm)|generate (?:a |an )?(?:code|program|script|function)|debug (?:this|my) code|fix (?:this|my) code|add (?:2|two) digits|hello world|fibonacci|palindrome|bubble sort|binary search)\b/i;

const MATH_HOMEWORK_PATTERN =
  /^\s*(?:what\s+is|calculate|compute|solve|evaluate)?\s*[-+]?\d+(?:\.\d+)?\s*[+\-*/^%]\s*[-+]?\d+(?:\.\d+)?\s*\??\s*$/i;

const MATH_CONCEPT_PATTERN =
  /\b(calculus|derivative|integral|quadratic equation|pythagorean|matrix multiplication|linear algebra|differential equation|theorem|proof of)\b/i;

const CREATIVE_OR_GENERAL_PATTERN =
  /\b(tell me a joke|make me laugh|write (?:me )?(?:a |an )?(?:essay|poem|poetry|story|song|lyrics|resume|cover letter|email|speech|assignment|homework|thesis|blog post|article)|riddle|who is the (?:president|prime minister|ceo|founder|king|queen)|capital of|stock price|bitcoin|ethereum|crypto(?:currency)?|horoscope|astrology|medical diagnosis|prescription|legal advice|history of|explain (?:quantum|relativity|blockchain|photosynthesis|machine learning|neural networks))\b/i;

/**
 * Deterministic pre-LLM domain guard for Genie.
 * Keeps all food-ordering, safety, multi-turn cart, greeting, and mixed ("coding late, hungry")
 * requests in scope while immediately refusing clearly unrelated requests without spending tokens.
 */
export function assessDomainScope(rawText: string): DomainScopeResult {
  const text = rawText.trim();
  if (!text) {
    return { inScope: true };
  }

  if (FOOD_OR_COMMERCE_SIGNAL.test(text)) {
    return { inScope: true };
  }

  if (CODING_PATTERN.test(text)) {
    return { inScope: false, category: "coding" };
  }

  if (MATH_HOMEWORK_PATTERN.test(text) || MATH_CONCEPT_PATTERN.test(text)) {
    return { inScope: false, category: "math_homework" };
  }

  if (CREATIVE_OR_GENERAL_PATTERN.test(text)) {
    return { inScope: false, category: "creative_or_general" };
  }

  return { inScope: true };
}
