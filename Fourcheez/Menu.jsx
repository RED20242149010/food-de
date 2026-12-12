
import { useMemo, useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./Menu.css";
import { useCart } from "../../context/CartTemp";

// Existing food images used as fallbacks
import loadedUltimate from "../../assets/Loaded Ultimate Cheez Box.png";
import sausageBlast from "../../assets/Sausage Blast Cheez Box.png";
import beefPizza from "../../assets/Gourmet BBQ Beef Pizza.png";
import steakBurger from "../../assets/Smoked Cheese Steak Burger.png";
import creamyPasta from "../../assets/Oven-Baked Creamy Pasta.png";
import goldenWedges from "../../assets/Golden Cheezy Wedges.png";
import gardenSalad from "../../assets/garden-salad.png";
import beefPasta from "../../assets/beef-pasta.png";

const API_URL = "http://localhost:5000/api/foods";
const REVIEWS_API_URL = "http://localhost:5000/api/reviews/food";
const RECOMMENDATIONS_API_URL =
  "http://localhost:5000/api/foods/recommended";

const SERVER_URL = "http://localhost:5000";

// ==========================================
// DEFAULT PRODUCT DETAILS
// ==========================================

const defaultProducts = [
  {
    id: 1,
    name: "Loaded Ultimate Cheez Box",
    category: "Cheez Boxes",
    price: 350,
    image: loadedUltimate,
    rating: 4.9,
    calories: 680,
    prepTime: 20,
    vegetarian: false,
    popular: 1,
    description:
      "Gourmet crisp chicken pops, double sausage, gold cheese sauce pool over golden New Market fries.",
    ingredients: [
      "Chicken pops",
      "Sausage",
      "Golden fries",
      "Cheese sauce",
    ],
  },
  {
    id: 2,
    name: "Sausage Blast Cheez Box",
    category: "Cheez Boxes",
    price: 260,
    image: sausageBlast,
    rating: 4.7,
    calories: 590,
    prepTime: 15,
    vegetarian: false,
    popular: 2,
    description:
      "Triple premium sliced sausages, crisp potato wedges, loaded with our trademark cheddar pool.",
    ingredients: [
      "Sausages",
      "Potato wedges",
      "Cheddar cheese",
      "Seasoning",
    ],
  },
  {
    id: 3,
    name: "Gourmet BBQ Beef Pizza",
    category: "Gourmet Pizza",
    price: 580,
    image: beefPizza,
    rating: 4.8,
    calories: 920,
    prepTime: 25,
    vegetarian: false,
    popular: 3,
    description:
      "Fresh thin crust pizza with shredded BBQ beef brisket, bell peppers, mozzarella, and gouda cheese swirl.",
    ingredients: [
      "Pizza crust",
      "BBQ beef",
      "Bell peppers",
      "Mozzarella",
      "Gouda cheese",
    ],
  },
  {
    id: 4,
    name: "Smoked Cheese Steak Burger",
    category: "Steak Burgers",
    price: 340,
    image: steakBurger,
    rating: 4.8,
    calories: 640,
    prepTime: 18,
    vegetarian: false,
    popular: 4,
    description:
      "Premium beef patty, caramelized onions, smoked provolone cheese, and 4Cheez signature burger sauce.",
    ingredients: [
      "Beef patty",
      "Burger bun",
      "Smoked cheese",
      "Onions",
      "Burger sauce",
    ],
  },
  {
    id: 5,
    name: "Oven-Baked Creamy Pasta",
    category: "Oven-Baked Pasta",
    price: 290,
    image: creamyPasta,
    rating: 4.7,
    calories: 580,
    prepTime: 15,
    vegetarian: false,
    popular: 5,
    description:
      "White sauce baked pasta with tender chicken, mushrooms, and a deep layer of caramelized parmesan cheese.",
    ingredients: [
      "Pasta",
      "White sauce",
      "Chicken",
      "Mushrooms",
      "Parmesan cheese",
    ],
  },
  {
    id: 6,
    name: "Golden Cheezy Wedges",
    category: "Sides and Drinks",
    price: 160,
    image: goldenWedges,
    rating: 4.5,
    calories: 340,
    prepTime: 10,
    vegetarian: true,
    popular: 6,
    description:
      "Thick-cut crispy seasoned potato wedges drizzled with warm jalapeno cheese dip.",
    ingredients: [
      "Potato wedges",
      "Cheese sauce",
      "Jalapeno",
      "Seasoning",
    ],
  },
  {
    id: 7,
    name: "Garden Fresh Salad",
    category: "Sides and Drinks",
    price: 190,
    image: gardenSalad,
    rating: 4.4,
    calories: 180,
    prepTime: 8,
    vegetarian: true,
    popular: 7,
    description:
      "A fresh garden salad with crisp vegetables and a light dressing.",
    ingredients: [
      "Lettuce",
      "Tomatoes",
      "Cucumber",
      "Fresh vegetables",
      "Dressing",
    ],
  },
  {
    id: 8,
    name: "Beefy Cheesy Pasta",
    category: "Oven-Baked Pasta",
    price: 320,
    image: beefPasta,
    rating: 4.6,
    calories: 620,
    prepTime: 18,
    vegetarian: false,
    popular: 8,
    description:
      "Rich, creamy pasta with savory beef and melted cheese.",
    ingredients: [
      "Pasta",
      "Beef",
      "Creamy sauce",
      "Melted cheese",
    ],
  },
];

const defaultCategories = [
  "All",
  "Cheez Boxes",
  "Gourmet Pizza",
  "Oven-Baked Pasta",
  "Steak Burgers",
  "Sides and Drinks",
];

// ==========================================
// IMAGE URL HELPER
// ==========================================

function getImageUrl(image) {
  if (!image) return "";

  if (
    image.startsWith("http://") ||
    image.startsWith("https://")
  ) {
    return image;
  }

  if (image.startsWith("/uploads/")) {
    return `${SERVER_URL}${image}`;
  }

  if (image.startsWith("/src/assets/")) {
    return `${window.location.origin}${image}`;
  }

  return `${SERVER_URL}${
    image.startsWith("/") ? "" : "/"
  }${image}`;
}

// ==========================================
// REVIEW DATE HELPER
// ==========================================

function formatReviewDate(date) {
  if (!date) return "";

  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }

  return parsedDate.toLocaleDateString();
}

// ==========================================
// STAR DISPLAY HELPER
// ==========================================

function StarRating({ rating }) {
  const roundedRating = Math.round(Number(rating) || 0);

  return (
    <span
      className="customer-star-rating"
      aria-label={`${rating} out of 5 stars`}
    >
      {"★".repeat(roundedRating)}
      {"☆".repeat(5 - roundedRating)}
    </span>
  );
}

// ==========================================
// MENU COMPONENT
// ==========================================

function Menu() {
  const {
    cart,
    addToCart,
    changeQuantity,
    removeFromCart,
    clearCart,
    cartCount,
    cartTotal,
  } = useCart();

  const [searchParams, setSearchParams] = useSearchParams();

  const urlSearch = searchParams.get("search") || "";

  const [products, setProducts] = useState(defaultProducts);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Customer reviews
  const [reviewsByProduct, setReviewsByProduct] = useState({});
  const [reviewsLoading, setReviewsLoading] = useState(false);

  // Customer recommendations
  const [recommendedProductIds, setRecommendedProductIds] =
    useState([]);

  const [recommendationsLoading, setRecommendationsLoading] =
    useState(true);

  const [search, setSearch] = useState(urlSearch);
  const [category, setCategory] = useState("All");
  const [sortBy, setSortBy] = useState("popular");
  const [maxPrice, setMaxPrice] = useState(1000);
  const [vegetarianOnly, setVegetarianOnly] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  // ==========================================
  // FETCH FOODS FROM BACKEND
  // ==========================================

  useEffect(() => {
    let isMounted = true;

    const fetchFoods = async () => {
      try {
        setLoading(true);
        setLoadError("");

        const response = await fetch(API_URL);

        if (!response.ok) {
          throw new Error("Could not connect to the food API.");
        }

        const data = await response.json();

        if (!data.success || !Array.isArray(data.foods)) {
          throw new Error("Invalid food data received from server.");
        }

        const formattedFoods = data.foods.map((food) => {
          const fallback = defaultProducts.find(
            (product) => product.id === food.productId
          );

          return {
            id: food.productId,

            name:
              food.name ||
              fallback?.name ||
              "Food Item",

            category:
              food.category ||
              fallback?.category ||
              "Other",

            price: Number(food.price) || 0,

            image:
              getImageUrl(food.image) ||
              fallback?.image ||
              "",

            rating:
              Number(food.rating) ||
              fallback?.rating ||
              0,

            calories:
              Number(food.calories) ||
              fallback?.calories ||
              0,

            prepTime:
              Number(food.prepTime) ||
              fallback?.prepTime ||
              0,

            vegetarian:
              typeof food.vegetarian === "boolean"
                ? food.vegetarian
                : fallback?.vegetarian || false,

            popular:
              Number(food.popular) ||
              fallback?.popular ||
              999,

            description:
              food.description ||
              fallback?.description ||
              "A delicious FourCheez food item.",

            ingredients:
              Array.isArray(food.ingredients) &&
              food.ingredients.length > 0
                ? food.ingredients
                : fallback?.ingredients || [],
          };
        });

        if (isMounted) {
          setProducts(formattedFoods);
        }
      } catch (error) {
        console.error("Food loading error:", error);

        if (isMounted) {
          setLoadError(
            "Could not load the latest food items. Showing default menu items."
          );

          setProducts(defaultProducts);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchFoods();

    return () => {
      isMounted = false;
    };
  }, []);

  // ==========================================
  // FETCH CUSTOMER RECOMMENDATIONS
  // ==========================================

  useEffect(() => {
    let isMounted = true;

    const fetchRecommendations = async () => {
      try {
        setRecommendationsLoading(true);

        const response = await fetch(
          RECOMMENDATIONS_API_URL
        );

        if (!response.ok) {
          throw new Error("Could not fetch recommendations.");
        }

        const data = await response.json();

        if (
          !data.success ||
          !Array.isArray(data.foods)
        ) {
          throw new Error(
            "Invalid recommendation data received."
          );
        }

        if (isMounted) {
          setRecommendedProductIds(
            data.foods.map((food) => food.productId)
          );
        }
      } catch (error) {
        console.error(
          "Recommendation loading error:",
          error
        );

        if (isMounted) {
          setRecommendedProductIds([]);
        }
      } finally {
        if (isMounted) {
          setRecommendationsLoading(false);
        }
      }
    };

    fetchRecommendations();

    return () => {
      isMounted = false;
    };
  }, []);

  // ==========================================
  // FETCH APPROVED REVIEWS FOR ALL FOODS
  // ==========================================

  useEffect(() => {
    let isMounted = true;

    const fetchAllReviews = async () => {
      try {
        setReviewsLoading(true);

        const results = await Promise.all(
          products.map(async (product) => {
            try {
              const response = await fetch(
                `${REVIEWS_API_URL}/${product.id}`
              );

              if (!response.ok) {
                throw new Error(
                  `Could not fetch reviews for ${product.name}`
                );
              }

              const data = await response.json();

              if (!data.success) {
                throw new Error(
                  "Invalid review response."
                );
              }

              return [
                product.id,
                {
                  totalReviews: data.totalReviews || 0,
                  averageRating: data.averageRating || 0,
                  reviews: Array.isArray(data.reviews)
                    ? data.reviews
                    : [],
                },
              ];
            } catch (error) {
              console.error(
                `Review loading error for ${product.name}:`,
                error
              );

              return [
                product.id,
                {
                  totalReviews: 0,
                  averageRating: 0,
                  reviews: [],
                },
              ];
            }
          })
        );

        if (isMounted) {
          setReviewsByProduct(
            Object.fromEntries(results)
          );
        }
      } finally {
        if (isMounted) {
          setReviewsLoading(false);
        }
      }
    };

    if (products.length > 0) {
      fetchAllReviews();
    }

    return () => {
      isMounted = false;
    };
  }, [products]);

  // ==========================================
  // GET PRODUCT RATING
  // ==========================================

  const getProductRating = (product) => {
    const reviewData = reviewsByProduct[product.id];

    if (reviewData?.totalReviews > 0) {
      return reviewData.averageRating;
    }

    return product.rating || 0;
  };

  // ==========================================
  // DYNAMIC CATEGORIES
  // ==========================================

  const categories = useMemo(() => {
    const databaseCategories = products
      .map((product) => product.category)
      .filter(Boolean);

    return [
      "All",
      ...new Set([
        ...defaultCategories.filter(
          (item) => item !== "All"
        ),
        ...databaseCategories,
      ]),
    ];
  }, [products]);

  // ==========================================
  // SEARCH SYNCHRONIZATION
  // ==========================================

  useEffect(() => {
    setSearch(urlSearch);
  }, [urlSearch]);

  const handleSearchChange = (event) => {
    const value = event.target.value;

    setSearch(value);

    if (value.trim()) {
      setSearchParams(
        { search: value },
        { replace: true }
      );
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const clearSearch = () => {
    setSearch("");
    setSearchParams({}, { replace: true });
  };

  // ==========================================
  // RESET FILTERS
  // ==========================================

  const resetFilters = () => {
    setSearch("");
    setCategory("All");
    setMaxPrice(1000);
    setVegetarianOnly(false);
    setSortBy("popular");
    setSearchParams({}, { replace: true });
  };

  // ==========================================
  // FILTER AND SORT PRODUCTS
  // ==========================================

  const filteredProducts = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    let result = products.filter((product) => {
      const matchesSearch =
        product.name.toLowerCase().includes(searchText) ||
        product.description.toLowerCase().includes(searchText) ||
        product.category.toLowerCase().includes(searchText) ||
        product.ingredients.some((ingredient) =>
          ingredient.toLowerCase().includes(searchText)
        );

      const matchesCategory =
        category === "All" ||
        product.category === category;

      const matchesPrice =
        product.price <= maxPrice;

      const matchesVegetarian =
        !vegetarianOnly || product.vegetarian;

      return (
        matchesSearch &&
        matchesCategory &&
        matchesPrice &&
        matchesVegetarian
      );
    });

    if (sortBy === "price-low") {
      result.sort((a, b) => a.price - b.price);
    } else if (sortBy === "price-high") {
      result.sort((a, b) => b.price - a.price);
    } else if (sortBy === "rating") {
      result.sort(
        (a, b) =>
          getProductRating(b) - getProductRating(a)
      );
    } else {
      result.sort(
        (a, b) => a.popular - b.popular
      );
    }

    return result;
  }, [
    products,
    search,
    category,
    maxPrice,
    vegetarianOnly,
    sortBy,
    reviewsByProduct,
  ]);

  // ==========================================
  // GET RECOMMENDED PRODUCTS
  // ==========================================

  const recommendedProducts = useMemo(() => {
    return products.filter((product) =>
      recommendedProductIds.includes(product.id)
    );
  }, [products, recommendedProductIds]);

  // ==========================================
  // CART QUANTITY
  // ==========================================

  const getQuantity = (productId) => {
    const item = cart.find(
      (cartItem) => cartItem.id === productId
    );

    return item ? item.quantity : 0;
  };

  // ==========================================
  // PAGE UI
  // ==========================================

  return (
    <main className="menu-page">

      {/* MENU HERO */}

      <section className="menu-hero">
        <p className="menu-eyebrow">
          MADE FRESH. LOADED WITH CHEESE.
        </p>

        <h1>Explore Our Cheesy Menu</h1>

        <p>
          Discover your favorites, from loaded Cheez Boxes to
          delicious pizzas, burgers, and creamy pasta.
        </p>

        <div className="menu-search">
          <span aria-hidden="true">⌕</span>

          <input
            type="search"
            placeholder="Search food or ingredients..."
            value={search}
            onChange={handleSearchChange}
            aria-label="Search food or ingredients"
          />

          {search && (
            <button
              type="button"
              onClick={clearSearch}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
      </section>

      {/* ==========================================
          RECOMMENDED FOR YOU
      ========================================== */}

      {!recommendationsLoading &&
        recommendedProducts.length > 0 && (
          <section className="recommended-section">
            <div className="recommended-section-heading">
              <div>
                <span className="recommended-eyebrow">
                  HANDPICKED BY FOURCHEEZ
                </span>

                <h2>Recommended for You</h2>

                <p>
                  Discover the delicious favorites we've
                  selected for you.
                </p>
              </div>

              <span className="recommended-count">
                {recommendedProducts.length} Featured
              </span>
            </div>

            <div className="recommended-food-grid">
              {recommendedProducts.map((product) => (
                <article
                  className="recommended-food-card"
                  key={product.id}
                >
                  <button
                    type="button"
                    className="recommended-image-button"
                    onClick={() =>
                      setSelectedProduct(product)
                    }
                    aria-label={`View ${product.name}`}
                  >
                    <img
                      src={product.image}
                      alt={product.name}
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.style.visibility =
                          "hidden";
                      }}
                    />

                    <span className="recommended-food-badge">
                      ⭐ Recommended
                    </span>
                  </button>

                  <div className="recommended-food-details">
                    <h3>{product.name}</h3>

                    <p>{product.description}</p>

                    <div className="recommended-food-bottom">
                      <strong>৳{product.price}</strong>

                      <button
                        type="button"
                        onClick={() => addToCart(product)}
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

      {/* ==========================================
          MAIN MENU CONTENT
      ========================================== */}

      <div className="menu-content">

        {/* FILTER SIDEBAR */}

        <aside className="menu-filters">
          <h2>Categories</h2>

          <div className="category-filters">
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                className={`category-btn ${
                  category === item ? "active" : ""
                }`}
                onClick={() => setCategory(item)}
              >
                <span>{item}</span>

                <span>
                  {item === "All"
                    ? products.length
                    : products.filter(
                        (product) =>
                          product.category === item
                      ).length}
                </span>
              </button>
            ))}
          </div>

          <div className="menu-price-filter">
            <div className="filter-heading">
              <h3>Maximum Price</h3>
              <strong>৳{maxPrice}</strong>
            </div>

            <input
              type="range"
              min="100"
              max="1000"
              step="10"
              value={maxPrice}
              onChange={(event) =>
                setMaxPrice(Number(event.target.value))
              }
              aria-label="Maximum price"
            />

            <div className="price-range-labels">
              <span>৳100</span>
              <span>৳1000</span>
            </div>
          </div>

          <label className="vegetarian-filter">
            <input
              type="checkbox"
              checked={vegetarianOnly}
              onChange={(event) =>
                setVegetarianOnly(event.target.checked)
              }
            />

            <span>Vegetarian only</span>
          </label>

          <button
            type="button"
            className="reset-filters-btn"
            onClick={resetFilters}
          >
            Reset Filters
          </button>
        </aside>

        {/* MENU RESULTS */}

        <section className="menu-results">
          <div className="menu-toolbar">
            <div className="menu-results-heading">
              <h2>
                {category === "All"
                  ? "Our Signature Menu"
                  : category}
              </h2>

              <p>
                {filteredProducts.length} delicious item
                {filteredProducts.length !== 1 ? "s" : ""} found
              </p>
            </div>

            <label className="menu-sort">
              <span>Sort by:</span>

              <select
                value={sortBy}
                onChange={(event) =>
                  setSortBy(event.target.value)
                }
              >
                <option value="popular">Popularity</option>
                <option value="rating">Top Rated</option>
                <option value="price-low">
                  Price: Low to High
                </option>
                <option value="price-high">
                  Price: High to Low
                </option>
              </select>
            </label>
          </div>

          {loading && (
            <p className="menu-loading">
              Loading delicious food items...
            </p>
          )}

          {!loading && loadError && (
            <p className="menu-error">
              {loadError}
            </p>
          )}

          {/* ACTIVE FILTERS */}

          <div className="menu-active-filters">
            <strong>Active Filters:</strong>

            {search.trim() && (
              <button
                type="button"
                onClick={clearSearch}
              >
                Search: {search} ×
              </button>
            )}

            {category !== "All" && (
              <button
                type="button"
                onClick={() => setCategory("All")}
              >
                {category} ×
              </button>
            )}

            {maxPrice < 1000 && (
              <button
                type="button"
                onClick={() => setMaxPrice(1000)}
              >
                Max ৳{maxPrice} ×
              </button>
            )}

            {vegetarianOnly && (
              <button
                type="button"
                onClick={() => setVegetarianOnly(false)}
              >
                Vegetarian ×
              </button>
            )}

            {!search.trim() &&
              category === "All" &&
              maxPrice === 1000 &&
              !vegetarianOnly && (
                <span>None</span>
              )}
          </div>

          {/* FOOD CARDS */}

          {filteredProducts.length > 0 ? (
            <div className="menu-grid">
              {filteredProducts.map((product) => {
                const quantity = getQuantity(product.id);

                const reviewData =
                  reviewsByProduct[product.id];

                const totalReviews =
                  reviewData?.totalReviews || 0;

                const averageRating =
                  reviewData?.averageRating || 0;

                return (
                  <article
                    className="menu-card"
                    key={product.id}
                  >
                    <button
                      type="button"
                      className="menu-product-image-button"
                      onClick={() =>
                        setSelectedProduct(product)
                      }
                      aria-label={`View ${product.name} details`}
                    >
                      <img
                        className="menu-product-image"
                        src={product.image}
                        alt={product.name}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.visibility =
                            "hidden";
                        }}
                      />

                      {product.vegetarian && (
                        <span className="vegetarian-badge">
                          Vegetarian
                        </span>
                      )}
                    </button>

                    <div className="menu-card-content">
                      <div className="menu-card-meta">
                        <span className="product-rating">
                          {totalReviews > 0 ? (
                            <>
                              <span aria-hidden="true">
                                ★
                              </span>{" "}
                              {averageRating.toFixed(1)}

                              <span className="review-count">
                                ({totalReviews})
                              </span>
                            </>
                          ) : (
                            <span className="no-reviews-label">
                              No reviews yet
                            </span>
                          )}
                        </span>

                        <span>
                          {product.calories} kcal
                        </span>

                        <span>
                          {product.prepTime} mins
                        </span>
                      </div>

                      <button
                        type="button"
                        className="menu-product-title"
                        onClick={() =>
                          setSelectedProduct(product)
                        }
                      >
                        {product.name}
                      </button>

                      <p className="menu-product-description">
                        {product.description}
                      </p>

                      <p className="product-ingredients">
                        <strong>Ingredients:</strong>{" "}
                        {product.ingredients.join(", ")}
                      </p>

                      <div className="menu-card-bottom">
                        <strong className="menu-product-price">
                          ৳{product.price}
                        </strong>

                        {quantity === 0 ? (
                          <button
                            type="button"
                            className="add-to-cart-btn"
                            onClick={() =>
                              addToCart(product)
                            }
                          >
                            Add to Cart
                          </button>
                        ) : (
                          <div className="menu-quantity-control">
                            <button
                              type="button"
                              onClick={() =>
                                changeQuantity(product.id, -1)
                              }
                              aria-label={`Remove one ${product.name}`}
                            >
                              −
                            </button>

                            <span>{quantity}</span>

                            <button
                              type="button"
                              onClick={() =>
                                addToCart(product)
                              }
                              aria-label={`Add one ${product.name}`}
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            !loading && (
              <div className="menu-empty-results">
                <span aria-hidden="true">🧀</span>

                <h3>No matching food found</h3>

                <p>
                  Try another search or reset your filters.
                </p>

                <button
                  type="button"
                  onClick={resetFilters}
                >
                  Show All Food
                </button>
              </div>
            )
          )}
        </section>
      </div>

      {/* ==========================================
          MINI CART
      ========================================== */}

      {cartCount > 0 && (
        <aside className="menu-mini-cart">
          <div className="mini-cart-heading">
            <div>
              <h3>Your Cheez Cart</h3>

              <p>
                {cartCount} item
                {cartCount !== 1 ? "s" : ""} added
              </p>
            </div>

            <button
              type="button"
              className="clear-cart-btn"
              onClick={clearCart}
            >
              Clear Cart
            </button>
          </div>

          <div className="mini-cart-items">
            {cart.map((item) => (
              <div
                className="mini-cart-item"
                key={item.id}
              >
                <div className="mini-cart-item-info">
                  <strong>{item.name}</strong>

                  <span>
                    ৳{item.price} × {item.quantity}
                  </span>
                </div>

                <div className="mini-cart-quantity">
                  <button
                    type="button"
                    onClick={() =>
                      changeQuantity(item.id, -1)
                    }
                    aria-label={`Remove one ${item.name}`}
                  >
                    −
                  </button>

                  <span>{item.quantity}</span>

                  <button
                    type="button"
                    onClick={() =>
                      addToCart(item)
                    }
                    aria-label={`Add one ${item.name}`}
                  >
                    +
                  </button>

                  <button
                    type="button"
                    className="mini-cart-remove"
                    onClick={() =>
                      removeFromCart(item.id)
                    }
                    aria-label={`Remove ${item.name} from cart`}
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mini-cart-total">
            <span>Subtotal</span>
            <strong>৳{cartTotal}</strong>
          </div>

          <Link
            to="/cart"
            className="view-cart-btn"
          >
            View Cart ({cartCount})
          </Link>
        </aside>
      )}

      {/* ==========================================
          PRODUCT DETAILS MODAL
      ========================================== */}

      {selectedProduct && (
        <div
          className="product-modal-overlay"
          onClick={() => setSelectedProduct(null)}
          role="presentation"
        >
          <section
            className="product-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
            onClick={(event) =>
              event.stopPropagation()
            }
          >
            <button
              type="button"
              className="product-modal-close"
              onClick={() =>
                setSelectedProduct(null)
              }
              aria-label="Close product details"
            >
              ×
            </button>

            <img
              className="product-modal-image"
              src={selectedProduct.image}
              alt={selectedProduct.name}
            />

            <div className="product-modal-content">
              <span className="modal-category">
                {selectedProduct.category}
              </span>

              <h2 id="product-modal-title">
                {selectedProduct.name}
              </h2>

              <div className="modal-product-meta">
                <span>
                  {reviewsByProduct[
                    selectedProduct.id
                  ]?.totalReviews > 0 ? (
                    <>
                      ★{" "}
                      {reviewsByProduct[
                        selectedProduct.id
                      ].averageRating.toFixed(1)}
                      {" "}customer rating
                    </>
                  ) : (
                    "No customer ratings yet"
                  )}
                </span>

                <span>
                  {selectedProduct.calories} kcal
                </span>

                <span>
                  {selectedProduct.prepTime} mins
                </span>
              </div>

              <p>{selectedProduct.description}</p>

              <h3>Ingredients</h3>

              <ul className="modal-ingredients">
                {selectedProduct.ingredients.map(
                  (ingredient) => (
                    <li key={ingredient}>
                      {ingredient}
                    </li>
                  )
                )}
              </ul>

              {/* CUSTOMER REVIEWS */}

              <div className="product-customer-reviews">
                <div className="customer-reviews-heading">
                  <h3>Customer Reviews</h3>

                  <span>
                    {reviewsByProduct[
                      selectedProduct.id
                    ]?.totalReviews || 0}{" "}
                    approved review(s)
                  </span>
                </div>

                {reviewsLoading &&
                !reviewsByProduct[
                  selectedProduct.id
                ] ? (
                  <p className="reviews-loading">
                    Loading customer reviews...
                  </p>
                ) : reviewsByProduct[
                    selectedProduct.id
                  ]?.reviews?.length > 0 ? (
                  <div className="customer-reviews-list">
                    {reviewsByProduct[
                      selectedProduct.id
                    ].reviews.map((review) => (
                      <article
                        className="customer-review-card"
                        key={review.id}
                      >
                        <div className="customer-review-top">
                          <strong>
                            {review.customerName}
                          </strong>

                          <span className="customer-review-date">
                            {formatReviewDate(
                              review.createdAt
                            )}
                          </span>
                        </div>

                        <div className="customer-review-stars">
                          <StarRating
                            rating={review.rating}
                          />

                          <span>
                            {review.rating}/5
                          </span>
                        </div>

                        <p className="customer-review-comment">
                          {review.comment}
                        </p>

                        {review.adminReply && (
                          <div className="customer-admin-reply">
                            <strong>
                              Reply from FourCheez
                            </strong>

                            <p>
                              {review.adminReply}
                            </p>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="no-customer-reviews">
                    <span aria-hidden="true">
                      ⭐
                    </span>

                    <p>
                      No approved customer reviews yet.
                    </p>

                    <small>
                      Be the first to share your experience!
                    </small>
                  </div>
                )}
              </div>

              <div className="modal-bottom">
                <strong>
                  ৳{selectedProduct.price}
                </strong>

                <button
                  type="button"
                  className="add-to-cart-btn"
                  onClick={() =>
                    addToCart(selectedProduct)
                  }
                >
                  Add to Cart
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

    </main>
  );
}

export default Menu;
