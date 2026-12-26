import Image from "next/image";
import Link from "next/link";
import { AppNav } from "@/components/AppNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import styles from "./home.module.css";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const CUISINES = [
  {
    name: "Biryani",
    description: "For the big cravings",
    image: "/images/cuisine-biryani.jpg",
    alt: "Spiced chicken biryani with fragrant rice",
  },
  {
    name: "South Indian",
    description: "Crisp, golden, comforting",
    image: "/images/cuisine-south.jpg",
    alt: "Golden dosa served with ghee",
  },
  {
    name: "North Indian",
    description: "Your comfort-food fix",
    image: "/images/cuisine-north.jpg",
    alt: "Paneer curry and naan on a banana leaf",
  },
  {
    name: "Desserts",
    description: "Save room for something sweet",
    image: "/images/cuisine-desserts.webp",
    alt: "Gulab jamun glistening with syrup",
  },
] as const;
const CRAVINGS = [
  { label: "Spicy veg under ₹300", prompt: "Find me something spicy veg under ₹300 within 30 min" },
  { label: "South Indian breakfast", prompt: "Show South Indian veg dishes ready fast" },
  { label: "No-peanut desserts", prompt: "Suggest desserts without peanuts under ₹250" },
] as const;
const MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "update_cart_item",
  "remove_from_cart",
  "replace_cart_item",
  "view_cart",
  "preview_order",
  "place_order",
  "list_orders",
  "track_order",
  "cancel_order",
] as const;

function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={diagonal ? "M6 18 18 6M6 6h12v12" : "M4 12h16m-6-6 6 6-6 6"} />
    </svg>
  );
}

export default function Home() {
  return (
    <div className={styles.page}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to food search
      </a>
      <AppNav authenticated={false} rightSlot={<ThemeToggle />} />
      <main id="main-content">
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="home-title">
          <div className={styles.heroCopy}>
            <h1 id="home-title">
              Good food.
              <br />
              Great mood.
            </h1>
            <p className={styles.intro}>
              Find your next favourite meal, from crispy dosas to a proper biryani. Pick your city
              and dig in.
            </p>
            <form
              id="meal-search"
              action="/discover"
              method="get"
              className={styles.search}
              role="search"
              aria-label="Find a meal"
            >
              <div className={styles.location}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 0 1 16 0Z" />
                  <circle cx="12" cy="10" r="2.5" />
                </svg>
                <div>
                  <label htmlFor="meal-city">Your city</label>
                  <select id="meal-city" name="city" defaultValue="Bengaluru">
                    {CITIES.map((city) => (
                      <option key={city}>{city}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className={styles.query}>
                <label htmlFor="meal-query" className="sr-only">
                  Search food or restaurants
                </label>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m16 16 5 5" />
                </svg>
                <input
                  id="meal-query"
                  type="search"
                  name="query"
                  placeholder="Search food…"
                  maxLength={120}
                />
              </div>
              <button type="submit" className={styles.findButton}>
                Find food
              </button>
            </form>
            <div className={styles.genieEntry}>
              <span>Or get meal ideas</span>
              <Link href="/chat">
                Order with Genie <Arrow />
              </Link>
            </div>
            <div className={styles.heroFacts}>
              <span>
                <strong>120</strong> restaurants
              </span>
              <span>
                <strong>6</strong> cities
              </span>
              <span>You choose. Then confirm.</span>
            </div>
          </div>
          <button
            type="submit"
            form="meal-search"
            name="cuisine"
            value="Biryani"
            className={styles.heroFood}
            aria-label="Explore biryani"
          >
            <Image
              src="/images/cuisine-biryani.jpg"
              alt="Chicken biryani with golden rice, fresh herbs and a boiled egg"
              fill
              preload
              sizes="(max-width: 760px) 100vw, (max-width: 1200px) 48vw, 570px"
              className={styles.foodImage}
            />
            <span className={styles.photoCaption}>
              <strong>Biryani, please.</strong>
              <span className={styles.photoArrow}>
                <Arrow diagonal />
              </span>
            </span>
          </button>
        </section>
        <section
          className={`${styles.container} ${styles.cuisines}`}
          aria-labelledby="cuisine-title"
        >
          <div className={styles.sectionHeading}>
            <h2 id="cuisine-title">Pick your craving</h2>
            <Link href="/discover" className={styles.textLink}>
              Browse menus <Arrow />
            </Link>
          </div>
          <div className={styles.cuisineGrid}>
            {CUISINES.map((cuisine) => (
              <button
                type="submit"
                form="meal-search"
                name="cuisine"
                value={cuisine.name}
                key={cuisine.name}
                className={styles.cuisine}
                aria-label={`Browse ${cuisine.name} menus`}
              >
                <span className={styles.cuisineImage}>
                  <Image
                    src={cuisine.image}
                    alt={cuisine.alt}
                    fill
                    sizes="(max-width: 760px) 46vw, (max-width: 1304px) 23vw, 292px"
                    className={styles.foodImage}
                  />
                </span>
                <span className={styles.cuisineName}>
                  <strong>{cuisine.name}</strong>
                  <Arrow diagonal />
                </span>
                <span className={styles.cuisineDescription}>{cuisine.description}</span>
              </button>
            ))}
          </div>
        </section>
        <section
          className={`${styles.container} ${styles.genieSection}`}
          aria-labelledby="genie-title"
        >
          <div className={styles.genieCopy}>
            <svg
              className={styles.spark}
              viewBox="0 0 40 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m20 3 4.5 12.5L37 20l-12.5 4.5L20 37l-4.5-12.5L3 20l12.5-4.5L20 3Z" />
            </svg>
            <h2 id="genie-title">
              Your craving.
              <br />
              Genie&apos;s got ideas.
            </h2>
            <p>
              Type or speak in English, Hindi or Hinglish. Choose from the suggestions, then review
              your order.
            </p>
            <Link href="/chat" className={styles.primaryLink}>
              Ask Genie <Arrow />
            </Link>
          </div>
          <div className={styles.promptList}>
            <p>Try a craving</p>
            {CRAVINGS.map((item) => (
              <Link key={item.label} href={`/chat?prompt=${encodeURIComponent(item.prompt)}`}>
                {item.label}
                <Arrow />
              </Link>
            ))}
          </div>
        </section>
        <section
          className={`${styles.container} ${styles.groupSection}`}
          aria-labelledby="group-title"
        >
          <div className={styles.groupImage}>
            <Image
              src="/images/restaurant-1.jpg"
              alt="A welcoming restaurant with wooden tables and warm yellow walls"
              fill
              sizes="(max-width: 760px) 100vw, 550px"
              className={styles.foodImage}
            />
          </div>
          <div className={styles.groupCopy}>
            <h2 id="group-title">
              Everyone&apos;s hungry.
              <br />
              Order together.
            </h2>
            <p>
              One restaurant, one shared cart. Send the invite and let everyone pick their
              favourites.
            </p>
            <Link href="/group" className={styles.groupButton}>
              Start a group order <Arrow />
            </Link>
          </div>
        </section>
        <section className={`${styles.container} ${styles.cities}`} aria-labelledby="city-title">
          <h2 id="city-title">Find food in your city</h2>
          <div className={styles.cityLinks}>
            {CITIES.map((city) => (
              <Link key={city} href={`/discover?city=${encodeURIComponent(city)}`}>
                {city}
                <Arrow diagonal />
              </Link>
            ))}
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.container}>
          <div className={styles.footerTop}>
            <p>Good food. Your call.</p>
            <nav aria-label="Footer navigation">
              <Link href="/chat">Genie Chat</Link>
              <Link href="/discover">Discover</Link>
              <Link href="/group">Group orders</Link>
              <Link href="/orders">Track orders</Link>
            </nav>
          </div>
          <div className={styles.footerDetails}>
            <details>
              <summary>Developer &amp; MCP integration</summary>
              <div className={styles.developerDetails}>
                <p>
                  12 authenticated commerce tools at <code>/mcp</code>. Evaluators can request a
                  Bearer token at <code>POST /api/eval/token</code>.
                </p>
                <Link href="/api/health">Check service health</Link>
                <div className={styles.toolList}>
                  {MCP_TOOLS.map((tool) => (
                    <code key={tool}>{tool}</code>
                  ))}
                </div>
              </div>
            </details>
            <details>
              <summary>Photo credits</summary>
              <div className={styles.credits}>
                <p>
                  Biryani:{" "}
                  <a href="https://commons.wikimedia.org/wiki/File:Chicken_Biryani.jpg">
                    Shehal Joseph, later version by Jbarta
                  </a>
                  , <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
                  Displayed with a responsive crop.
                </p>
                <p>
                  Other food photographs via Wikimedia Commons: Rajeeb Dutta (CC BY-SA 4.0), Charles
                  Haynes (CC BY-SA 2.0), and CC0 collections.
                </p>
                <p>
                  Restaurant:{" "}
                  <a href="https://unsplash.com/photos/a-restaurant-with-yellow-walls-and-wooden-tables-6BO-DVSBtqs">
                    Sourav EK
                  </a>
                  , <a href="https://unsplash.com/license">Unsplash License</a>. Photos illustrate
                  the catalogue.
                </p>
              </div>
            </details>
          </div>
          <p className={styles.footerNote}>
            Menus use declared allergen tags and cannot verify kitchen cross-contact. Delivery
            tracking is simulated.
          </p>
        </div>
      </footer>
    </div>
  );
}
