"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./RestaurantCarousel.module.css";

export interface DishResult {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  priceInr: number;
  etaMinutes: number;
  rating: number;
  safeForUser: boolean;
  blockedReasons: string[];
}

export interface RestaurantCardData {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  isOpen: boolean;
  estimatedEtaMinutes?: number;
  minMatchingPriceInr?: number;
}

export interface RestaurantSearchRow extends RestaurantCardData {
  merchantSummary: string;
  priceBand: number;
  openHours: string;
  estimatedEtaMinutes: number;
  matchingDishCount: number;
  minMatchingPriceInr: number;
  matchingDishes: DishResult[];
}

export function restaurantImage(restaurantId: string) {
  let hash = 2166136261;
  for (const character of restaurantId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `/images/restaurant-${((hash >>> 0) % 7) + 1}.jpg`;
}

export function RestaurantCarousel<Restaurant extends RestaurantCardData>({
  restaurants,
  onOpenMenu,
  onAddDish,
  onSelectRestaurant,
  selectedRestaurantId,
  busy = false,
  heading = "Find your next meal",
}: {
  restaurants: (Restaurant & { matchingDishes?: DishResult[] })[];
  onOpenMenu?: (restaurant: Restaurant) => void;
  onAddDish?: (dishId: string) => void;
  onSelectRestaurant?: (restaurant: Restaurant) => void;
  selectedRestaurantId?: string;
  busy?: boolean;
  heading?: string;
}) {
  const railRef = useRef<HTMLUListElement>(null);
  const [position, setPosition] = useState({ previous: false, next: false });
  const updatePosition = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    const next = {
      previous: rail.scrollLeft > 4,
      next: rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4,
    };
    setPosition((current) =>
      current.previous === next.previous && current.next === next.next ? current : next,
    );
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    rail.scrollTo({ left: 0, behavior: "instant" });
    const observer = new ResizeObserver(updatePosition);
    observer.observe(rail);
    return () => observer.disconnect();
  }, [restaurants, updatePosition]);

  function skip(direction: number) {
    const rail = railRef.current;
    if (!rail) return;
    const step = (rail.firstElementChild?.getBoundingClientRect().width ?? rail.clientWidth) + 16;
    rail.scrollBy({
      left: direction * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <section aria-label="Restaurant cards" aria-roledescription="carousel">
      <div className={styles.toolbar}>
        <div>
          <h2>{heading}</h2>
          <p>Swipe through restaurants or use the arrows.</p>
        </div>
        <div className={styles.controls}>
          <button
            type="button"
            aria-label="Previous restaurant"
            disabled={!position.previous}
            onClick={() => skip(-1)}
            title="Previous restaurant"
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Next restaurant"
            disabled={!position.next}
            onClick={() => skip(1)}
            title="Next restaurant"
          >
            →
          </button>
        </div>
      </div>
      <ul
        ref={railRef}
        className={styles.rail}
        role="region"
        aria-label="Restaurants"
        tabIndex={0}
        onScroll={updatePosition}
        onKeyDown={(event) => {
          if (
            event.target !== event.currentTarget ||
            !["ArrowLeft", "ArrowRight"].includes(event.key)
          )
            return;
          event.preventDefault();
          skip(event.key === "ArrowRight" ? 1 : -1);
        }}
      >
        {restaurants.map((rest) => (
          // ui-slop-ignore crowded-row-actions -- Each dish has one Add action; the menu action opens the restaurant's menu.
          <li key={rest.id} className={styles.slide}>
            <article aria-label={rest.name} className={styles.card}>
              <div className={styles.image}>
                <Image
                  src={restaurantImage(rest.id)}
                  alt=""
                  fill
                  sizes="(max-width: 600px) 85vw, 360px"
                  draggable={false}
                />
                <span className={`${styles.status} ${!rest.isOpen ? styles.closed : ""}`}>
                  {rest.isOpen ? "Open" : "Closed"}
                </span>
              </div>
              <div className={styles.content}>
                <p className={styles.cuisine}>
                  {rest.cuisine} · {rest.city}
                </p>
                <h3>{rest.name}</h3>
                <p className={styles.meta}>
                  <span>★ {rest.rating}</span>
                  {rest.estimatedEtaMinutes !== undefined && ` · ${rest.estimatedEtaMinutes} min`}
                  {rest.minMatchingPriceInr !== undefined && ` · from ₹${rest.minMatchingPriceInr}`}
                </p>
                {!onSelectRestaurant && onAddDish && (
                  <div className={styles.dishes}>
                    {rest.matchingDishes?.slice(0, 2).map((dish) => (
                      <div key={dish.id} className={styles.dish}>
                        <span>
                          {dish.name}
                          <small>₹{dish.priceInr}</small>
                        </span>
                        <button
                          type="button"
                          disabled={!rest.isOpen || !dish.safeForUser}
                          onClick={() => onAddDish(dish.id)}
                          aria-label={`Add ${dish.name} from ${rest.name}`}
                        >
                          + Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {onSelectRestaurant ? (
                  <button
                    className={`${styles.menu} ${selectedRestaurantId === rest.id ? styles.chosen : ""}`}
                    type="button"
                    disabled={busy || !rest.isOpen}
                    aria-pressed={selectedRestaurantId === rest.id}
                    aria-label={`Select ${rest.name}`}
                    onClick={() => onSelectRestaurant(rest)}
                  >
                    {selectedRestaurantId === rest.id ? "✓ Selected" : "Choose restaurant"}
                  </button>
                ) : (
                  onOpenMenu && (
                    <button className={styles.menu} type="button" onClick={() => onOpenMenu(rest)}>
                      View Full Menu
                    </button>
                  )
                )}
              </div>
            </article>
          </li>
        ))}
      </ul>
    </section>
  );
}
