
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCart } from "../../context/CartTemp";
import "./AIAssistant.css";

const API_BASE = "http://localhost:5000";
const MAX_HISTORY_MESSAGES = 12;

const localImages = import.meta.glob("../../assets/*", {
  eager: true,
  query: "?url",
  import: "default",
});

const INITIAL_GREETING = {
  id: "welcome",
  sender: "assistant",
  text:
    "Hello! 👋 I'm your FourCheez Chef Assistant, powered by Gemini.\n\nI can help you explore our menu, find food within your budget, recommend meals based on your previous orders, and check your order status.\n\n I can also remember our recent conversation, so you can ask follow-up questions without repeating everything.\n\nWhat would you like to know?",
  foods: [],
};

const quickSuggestions = [
  "What food can I get under ৳300?",
  "Suggest a combination under ৳500",
  "Show me low-calorie foods",
  "Recommend food based on my previous orders",
  "What is the status of my latest order?",
  "What food did I order last time?",
];

function getCustomerToken() {
  return (
    localStorage.getItem("token") ||
    sessionStorage.getItem("token") ||
    ""
  );
}

// ======================================================
// IMAGE HELPERS
// ======================================================

function getImageUrl(image) {
  if (!image || typeof image !== "string") return "";

  if (
    image.startsWith("http://") ||
    image.startsWith("https://") ||
    image.startsWith("data:")
  ) {
    return image;
  }

  if (image.startsWith("/uploads/")) {
    return `${API_BASE}${image}`;
  }

  if (image.startsWith("uploads/")) {
    return `${API_BASE}/${image}`;
  }

  const imageName = image.split("/").pop();

  const matchingImage = Object.entries(localImages).find(([path]) =>
    path.toLowerCase().endsWith(`/${imageName.toLowerCase()}`)
  );

  return matchingImage ? matchingImage[1] : image;
}

// ======================================================
// FOOD HELPERS
// ======================================================

function normalizeFood(food) {
  if (!food || typeof food !== "object") {
    return {
      id: "",
      name: "FourCheez Food",
      price: 0,
      category: "FourCheez Menu",
      description: "",
      image: "",
      ingredients: [],
    };
  }

  return {
    ...food,
    id: food._id || food.id || food.productId,
    name: food.name || food.title || "FourCheez Food",
    price: Number(food.price || 0),
    category: food.category || "FourCheez Menu",
    description: food.description || "",
    image: getImageUrl(food.image || food.imageUrl || food.img),
    calories: food.calories,
    prepTime: food.prepTime || food.preparationTime || "",
    vegetarian: Boolean(food.vegetarian),
    ingredients: Array.isArray(food.ingredients)
      ? food.ingredients
      : [],
  };
}

function extractFoods(data) {
  if (!data) return [];

  const possibleLists = [
    data.foods,
    data.recommendations,
    data.menu,
    data.items,
    data.combination,
    data.results,
  ];

  for (const list of possibleLists) {
    if (Array.isArray(list)) {
      return list.map((item) =>
        normalizeFood(item?.food || item)
      );
    }
  }

  return [];
}

function formatPrice(price) {
  return `৳${Number(price || 0).toLocaleString("en-BD")}`;
}

// ======================================================
// CONVERSATION HELPERS
// ======================================================

function buildConversationHistory(messages) {
  return messages
    .filter(
      (message) =>
        message &&
        ["user", "assistant"].includes(message.role || message.sender) &&
        typeof message.text === "string" &&
        message.text.trim()
    )
    .map((message) => ({
      role: message.role || message.sender,
      text: message.text.trim().slice(0, 2000),
    }))
    .slice(-MAX_HISTORY_MESSAGES);
}

function getRecentUserMessages(history) {
  return history
    .filter((item) => item.role === "user")
    .map((item) => item.text)
    .slice(-4);
}

function getRecentAssistantMessages(history) {
  return history
    .filter((item) => item.role === "assistant")
    .map((item) => item.text)
    .slice(-4);
}

function isOrderFollowUp(message, history) {
  if (!history.length) return false;

  const text = message.toLowerCase();

  const followUpPatterns =
    /\b(it|its|that|this|same|there|that one|the order|my last one|what about it|and then)\b/i;

  if (!followUpPatterns.test(text)) return false;

  const previousOrderDiscussion = history.some((item) =>
    /\b(order|payment|paid|delivery|delivered|tracking|transaction|latest order|order status)\b/i.test(
      item.text
    )
  );

  return previousOrderDiscussion;
}

// ======================================================
// QUESTION DETECTION
// ======================================================

function isPersonalizedRecommendationQuestion(message) {
  const text = message.toLowerCase();

  return (
    text.includes("previous order") ||
    text.includes("previous orders") ||
    text.includes("based on my order") ||
    text.includes("based on my orders") ||
    text.includes("based on what i ordered") ||
    text.includes("based on my history") ||
    text.includes("recommend for me") ||
    text.includes("personalized recommendation") ||
    text.includes("personalised recommendation") ||
    text.includes("what should i eat") ||
    text.includes("what should i order") ||
    text.includes("recommend something for me")
  );
}

function isOrderQuestion(message) {
  const text = message.toLowerCase();

  const keywords = [
    "my order",
    "my orders",
    "latest order",
    "last order",
    "previous order",
    "previous orders",
    "order status",
    "track my order",
    "track order",
    "what did i order",
    "what food did i order",
    "food i ordered",
    "order history",
    "payment status",
    "my payment",
    "how much did i pay",
    "how much was my order",
    "total of my order",
    "my recent order",
    "recent orders",
  ];

  return keywords.some((keyword) => text.includes(keyword));
}

function isBudgetQuestion(message) {
  const text = message.toLowerCase();

  return (
    /\b(under|below|within|less than|up to|maximum|max|budget|spend|spending|have|got)\b/.test(
      text
    ) &&
    (/\d/.test(text) ||
      text.includes("budget") ||
      text.includes("money"))
  );
}

function isBudgetFollowUp(message, history) {
  if (!history?.length) return false;

  const text = message.toLowerCase();

  const followUpPattern =
    /\b(cheaper|less expensive|more affordable|different|another|other|instead|alternative|replace|change|more options|more choices|something else)\b/i;

  if (!followUpPattern.test(text)) return false;

  return history.some(
    (item) =>
      item.role === "user" &&
      typeof item.text === "string" &&
      isBudgetQuestion(item.text)
  );
}

function isMenuQuestion(message) {
  const text = message.toLowerCase();

  const keywords = [
    "menu",
    "food",
    "foods",
    "available",
    "vegetarian",
    "vegan",
    "calorie",
    "calories",
    "healthy",
    "popular",
    "recommended",
    "recommend",
    "ingredients",
    "ingredient",
    "price",
    "cheez",
    "pizza",
    "burger",
    "pasta",
    "salad",
    "wedges",
    "fries",
  ];

  return keywords.some((keyword) => text.includes(keyword));
}

function isFoodFollowUp(message, history) {
  if (!history?.length) return false;

  const text = message.toLowerCase();

  const followUpPattern =
    /\b(it|its|that|this|those|them|that one|the food|the item|the dish|more about it|tell me more|what about|how about)\b/i;

  if (!followUpPattern.test(text)) return false;

  const previousFoodDiscussion = history.some(
    (item) =>
      item.role === "assistant" &&
      /\b(food|foods|menu|ingredients|calories|price|recommended|pasta|burger|pizza|fries|wedges|salad|cheez)\b/i.test(
        item.text
      )
  );

  return previousFoodDiscussion;
}

// ======================================================
// LOCAL MENU ANSWERS
// ======================================================

function getLocalMenuAnswer(message, foods) {
  const text = message.toLowerCase();

  if (!foods.length) return null;

  if (
    text.includes("vegetarian") ||
    text.includes("veg food") ||
    text.includes("vegetarian food")
  ) {
    const vegetarianFoods = foods.filter(
      (food) => food.vegetarian === true
    );

    if (!vegetarianFoods.length) {
      return {
        reply:
          "I couldn't find any available vegetarian items in the current menu.",
        foods: [],
      };
    }

    return {
      reply: "Here are the available vegetarian foods from our menu:",
      foods: vegetarianFoods,
    };
  }

  if (
    text.includes("low calorie") ||
    text.includes("low-calorie") ||
    text.includes("healthy food") ||
    text.includes("fewer calories")
  ) {
    const lowCalorieFoods = foods
      .filter((food) => Number(food.calories) > 0)
      .sort(
        (a, b) => Number(a.calories) - Number(b.calories)
      )
      .slice(0, 5);

    if (!lowCalorieFoods.length) {
      return {
        reply: "I couldn't find calorie information for the menu items.",
        foods: [],
      };
    }

    return {
      reply: "Here are some lower-calorie options from our menu:",
      foods: lowCalorieFoods,
    };
  }

  if (
    text.includes("popular food") ||
    text.includes("popular items") ||
    text.includes("most popular")
  ) {
    const popularFoods = foods
      .filter((food) => food.popular || food.isRecommended)
      .slice(0, 5);

    return {
      reply: "Here are some popular choices from FourCheez:",
      foods: popularFoods.length ? popularFoods : foods.slice(0, 5),
    };
  }

  if (
    text.includes("show menu") ||
    text.includes("all food") ||
    text.includes("all foods") ||
    text.includes("what is available") ||
    text.includes("what's available")
  ) {
    return {
      reply: "Here is our current available FourCheez menu:",
      foods: foods.slice(0, 10),
    };
  }

  return null;
}

// ======================================================
// FOOD CARD
// ======================================================

function FoodCard({ food, onAdd, added }) {
  return (
    <div className="ai-food-card">
      <div className="ai-food-image">
        {food.image ? (
          <img src={food.image} alt={food.name} />
        ) : (
          <div className="ai-food-image-placeholder">🍽️</div>
        )}
      </div>

      <div className="ai-food-details">
        <h4>{food.name}</h4>

        <span className="ai-food-category">
          {food.category}
        </span>

        {food.description && <p>{food.description}</p>}

        {food.ingredients?.length > 0 && (
          <p className="ai-food-ingredients">
            <strong>Ingredients:</strong>{" "}
            {food.ingredients.join(", ")}
          </p>
        )}

        <div className="ai-food-meta">
          {food.calories !== undefined &&
            food.calories !== null && (
              <span>🔥 {food.calories} kcal</span>
            )}

          {food.prepTime && <span>⏱️ {food.prepTime}</span>}

          {food.vegetarian && <span>🌱 Vegetarian</span>}
        </div>

        <div className="ai-food-card-bottom">
          <strong>{formatPrice(food.price)}</strong>

          <button
            type="button"
            onClick={() => onAdd(food)}
            disabled={added}
            className="ai-add-cart-btn"
          >
            {added ? "Added ✓" : "Add to Cart"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ======================================================
// RECOMMENDATION LIST
// ======================================================

function RecommendationList({
  foods,
  onAdd,
  addedFoodIds,
}) {
  if (!foods?.length) return null;

  return (
    <div className="ai-recommendation-list">
      {foods.map((food, index) => (
        <FoodCard
          key={food.id || food._id || `${food.name}-${index}`}
          food={food}
          onAdd={onAdd}
          added={addedFoodIds.includes(String(food.id))}
        />
      ))}
    </div>
  );
}

function AssistantMessage({ message }) {
  return <div className="ai-message-text">{message}</div>;
}

// ======================================================
// MAIN AI ASSISTANT
// ======================================================

function AIAssistant() {
  const { addToCart } = useCart();

  const [messages, setMessages] = useState([
    INITIAL_GREETING,
  ]);

  const [input, setInput] = useState("");
  const [menuProducts, setMenuProducts] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState("");

  const [personalizedFoods, setPersonalizedFoods] = useState([]);
  const [personalizedInfo, setPersonalizedInfo] = useState("");

  const [budgetFoods, setBudgetFoods] = useState([]);
  const [budgetInfo, setBudgetInfo] = useState("");

  const [addedFoodIds, setAddedFoodIds] = useState([]);
  const [addedCombination, setAddedCombination] = useState(false);

  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);

  const conversationHistoryRef = useRef([]);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);

  // ====================================================
  // AUTO SCROLL
  // ====================================================

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
    });
  }, [messages, loading]);

  // ====================================================
  // ADD FOOD TO CART
  // ====================================================

  const addFoodToCart = useCallback(
    (food) => {
      if (!food) return;

      addToCart(food);

      const id = String(
        food.id || food._id || food.productId
      );

      setAddedFoodIds((previous) =>
        previous.includes(id) ? previous : [...previous, id]
      );
    },
    [addToCart]
  );

  // ====================================================
  // LOAD MENU
  // ====================================================

  const loadMenu = useCallback(async () => {
    try {
      setMenuLoading(true);
      setMenuError("");

      const response = await fetch(`${API_BASE}/api/foods`);

      if (!response.ok) {
        throw new Error("Unable to load the menu.");
      }

      const data = await response.json();

      const foods = Array.isArray(data)
        ? data
        : data.foods || data.items || [];

      setMenuProducts(
        foods
          .filter((food) => food.isAvailable !== false)
          .map(normalizeFood)
      );
    } catch (error) {
      console.error("Menu loading error:", error);
      setMenuError("Unable to load the menu right now.");
    } finally {
      setMenuLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  // ====================================================
  // ADD COMBINATION TO CART
  // ====================================================

  const addCombinationToCart = (foods) => {
    if (!foods?.length) return;

    foods.forEach((item) => {
      const food = normalizeFood(item.food || item);
      const quantity = Math.max(1, Number(item.quantity || 1));

      for (let i = 0; i < quantity; i += 1) {
        addToCart(food);
      }
    });

    setAddedCombination(true);
  };

  // ====================================================
  // PERSONALIZED RECOMMENDATIONS
  // ====================================================

  const fetchPersonalizedRecommendations = async () => {
    const token = getCustomerToken();

    if (!token) {
      return {
        reply:
          "Please sign in to your customer account first. Then I can recommend food based on your previous orders.",
        foods: [],
      };
    }

    try {
      const response = await fetch(
        `${API_BASE}/api/ai/recommendations`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          reply:
            data.message ||
            "I couldn't load your personalized recommendations.",
          foods: [],
        };
      }

      const foods = extractFoods(data);

      setPersonalizedFoods(foods);
      setPersonalizedInfo(
        data.reply ||
          "Recommended based on your previous orders:"
      );

      return {
        reply:
          data.reply ||
          "Here are some recommendations based on your previous orders:",
        foods,
      };
    } catch (error) {
      console.error("Personalized recommendation error:", error);

      return {
        reply:
          "I couldn't connect to the recommendation service. Please try again.",
        foods: [],
      };
    }
  };

  // ====================================================
  // BUDGET RECOMMENDATIONS
  // ====================================================

  const fetchBudgetRecommendations = async (
    message,
    conversationHistory
  ) => {
    try {
      const response = await fetch(`${API_BASE}/api/ai/budget`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          conversationHistory,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          reply:
            data.message ||
            "I couldn't find a suitable combination for that budget.",
          foods: [],
        };
      }

      const foods = extractFoods(data);

      setBudgetFoods(foods);
      setBudgetInfo(data.reply || "");

      const combinationItems = Array.isArray(data.combination)
        ? data.combination
        : data.combination === true &&
            Array.isArray(data.recommendations)
          ? data.recommendations
          : [];

      return {
        reply:
          data.reply ||
          "Here are some options within your budget:",
        foods,
        combination: combinationItems,
        total: data.total,
        remaining: data.remaining,
      };
    } catch (error) {
      console.error("Budget recommendation error:", error);

      return {
        reply:
          "I couldn't calculate your budget recommendations right now.",
        foods: [],
      };
    }
  };

  // ====================================================
  // ORDER ASSISTANT
  // ====================================================

  const askOrderAssistant = async (
    message,
    conversationHistory
  ) => {
    const token = getCustomerToken();

    if (!token) {
      return {
        reply:
          "Please sign in to your customer account to check your orders and order history.",
        foods: [],
      };
    }

    try {
      const response = await fetch(`${API_BASE}/api/ai/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message,
          conversationHistory,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          reply:
            data.message ||
            "I couldn't retrieve your order information.",
          foods: [],
        };
      }

      return {
        reply:
          data.reply ||
          data.answer ||
          "I couldn't find an answer for that order question.",
        foods: extractFoods(data),
      };
    } catch (error) {
      console.error("Order assistant error:", error);

      return {
        reply:
          "I couldn't connect to the order service. Please try again.",
        foods: [],
      };
    }
  };

  // ====================================================
  // GEMINI CHAT WITH CONVERSATION MEMORY
  // ====================================================

  const askGemini = async (
    message,
    conversationHistory
  ) => {
    try {
      const response = await fetch(`${API_BASE}/api/ai/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          products: menuProducts,
          conversationHistory,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          reply:
            data.message ||
            "Sorry, I couldn't process your question.",
          foods: [],
        };
      }

      return {
        reply:
          data.reply ||
          data.answer ||
          data.message ||
          "How else can I help you?",
        foods: extractFoods(data),
      };
    } catch (error) {
      console.error("Gemini assistant error:", error);

      return {
        reply:
          "I'm having trouble connecting right now. Please try again.",
        foods: [],
      };
    }
  };

  // ====================================================
  // NEW CHAT
  // ====================================================

  const startNewChat = () => {
    if (loading) return;

    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    setListening(false);

    conversationHistoryRef.current = [];

    setMessages([
      {
        ...INITIAL_GREETING,
        id: `welcome-${Date.now()}`,
      },
    ]);

    setInput("");

    setPersonalizedFoods([]);
    setPersonalizedInfo("");
    setBudgetFoods([]);
    setBudgetInfo("");
    setAddedCombination(false);

    inputRef.current?.focus();
  };

  // ====================================================
  // SEND MESSAGE
  // ====================================================

  const sendMessage = async (messageText = input) => {
    const message = String(messageText || "").trim();

    if (!message || loading) return;

    const conversationHistory = [
      ...conversationHistoryRef.current,
    ];

    const userMessage = {
      id: `user-${Date.now()}`,
      sender: "user",
      text: message,
      foods: [],
    };

    setMessages((previous) => [
      ...previous,
      userMessage,
    ]);

    setInput("");
    setLoading(true);

    setPersonalizedFoods([]);
    setPersonalizedInfo("");
    setBudgetFoods([]);
    setBudgetInfo("");
    setAddedCombination(false);

    let result;

    try {
      const personalizedQuestion =
        isPersonalizedRecommendationQuestion(message);

      const orderQuestion =
        isOrderQuestion(message) ||
        isOrderFollowUp(message, conversationHistory);

      const budgetQuestion =
        isBudgetQuestion(message) ||
        isBudgetFollowUp(message, conversationHistory);

      const foodFollowUp =
        isFoodFollowUp(message, conversationHistory);

      const menuQuestion =
        isMenuQuestion(message) || foodFollowUp;

      if (personalizedQuestion) {
        result = await fetchPersonalizedRecommendations();
      } else if (orderQuestion) {
        result = await askOrderAssistant(
          message,
          conversationHistory
        );
      } else if (budgetQuestion) {
        result = await fetchBudgetRecommendations(
          message,
          conversationHistory
        );
      } else if (menuQuestion) {
        const localAnswer = getLocalMenuAnswer(
          message,
          menuProducts
        );

        if (localAnswer && !foodFollowUp) {
          result = localAnswer;
        } else {
          result = await askGemini(
            message,
            conversationHistory
          );
        }
      } else {
        result = await askGemini(
          message,
          conversationHistory
        );
      }

      const assistantReply =
        result?.reply || "How else can I help you?";

      const assistantMessage = {
        id: `assistant-${Date.now()}`,
        sender: "assistant",
        text: assistantReply,
        foods: result?.foods || [],
        combination: result?.combination || [],
        total: result?.total,
        remaining: result?.remaining,
      };

      const recommendedFoodNames = [
        ...(result?.foods || []).map((food) => food.name),

        ...(result?.combination || []).map((item) =>
          normalizeFood(item.food || item).name
        ),
      ];

      const uniqueFoodNames = [
        ...new Set(recommendedFoodNames.filter(Boolean)),
      ];

      const assistantHistoryText = uniqueFoodNames.length
        ? `${assistantReply}\nRecommended food items: ${uniqueFoodNames.join(", ")}`
        : assistantReply;

      conversationHistoryRef.current = [
        ...conversationHistory,
        {
          role: "user",
          text: message,
        },
        {
          role: "assistant",
          text: assistantHistoryText,
        },
      ].slice(-MAX_HISTORY_MESSAGES);

      setMessages((previous) => [
        ...previous,
        assistantMessage,
      ]);
    } catch (error) {
      console.error("Message sending error:", error);

      const errorReply =
        "Sorry! Something went wrong. Please try asking again.";

      conversationHistoryRef.current = [
        ...conversationHistory,
        {
          role: "user",
          text: message,
        },
        {
          role: "assistant",
          text: errorReply,
        },
      ].slice(-MAX_HISTORY_MESSAGES);

      setMessages((previous) => [
        ...previous,
        {
          id: `error-${Date.now()}`,
          sender: "assistant",
          text: errorReply,
          foods: [],
        },
      ]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  // ====================================================
  // VOICE RECOGNITION
  // ====================================================

  const startVoiceRecognition = () => {
    const SpeechRecognition =
      window.SpeechRecognition ||
      window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert(
        "Voice recognition is not supported in this browser. Please use Google Chrome."
      );
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognition();

    recognition.lang = "en-US";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event) => {
      const transcript =
        event.results[0][0].transcript;

      setInput(transcript);
    };

    recognition.onerror = (event) => {
      console.error("Voice recognition error:", event.error);
      setListening(false);
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  // ====================================================
  // KEYBOARD
  // ====================================================

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  // ====================================================
  // RENDER FOOD CARDS
  // ====================================================

  const renderMessageFoods = (message) => {
    if (!message.foods?.length) return null;

    return (
      <RecommendationList
        foods={message.foods}
        onAdd={addFoodToCart}
        addedFoodIds={addedFoodIds}
      />
    );
  };

  // ====================================================
  // UI
  // ====================================================

  return (
    <div className="ai-assistant-page">
      <div className="ai-assistant-container">
        <div className="ai-assistant-header">
          <div className="ai-assistant-header-left">
            <div className="ai-assistant-avatar">
              🤖
            </div>

            <div>
              <h2>FourCheez Chef Assistant</h2>

              <p>
                <span className="ai-online-dot"></span>
                Powered by Gemini · Conversation Memory
              </p>
            </div>
          </div>

          <div className="ai-header-actions">
            <button
              type="button"
              className="ai-menu-link"
              onClick={startNewChat}
              disabled={loading}
              title="Clear this conversation and start again"
            >
              + New Chat
            </button>

            <Link to="/menu" className="ai-menu-link">
              Explore Menu
            </Link>
          </div>
        </div>

        <div className="ai-assistant-content">
          <div className="ai-chat-area">
            <div className="ai-messages">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`ai-message-row ${
                    message.sender === "user"
                      ? "ai-user-row"
                      : "ai-assistant-row"
                  }`}
                >
                  {message.sender === "assistant" && (
                    <div className="ai-small-avatar">
                      🤖
                    </div>
                  )}

                  <div
                    className={`ai-message-bubble ${
                      message.sender === "user"
                        ? "ai-user-message"
                        : "ai-assistant-message"
                    }`}
                  >
                    <AssistantMessage message={message.text} />

                    {renderMessageFoods(message)}

                    {message.combination?.length > 0 && (
                      <div className="ai-combination">
                        <h4>Your budget combination</h4>

                        {message.combination.map(
                          (item, index) => {
                            const food = normalizeFood(
                              item.food || item
                            );

                            const quantity = Number(
                              item.quantity || 1
                            );

                            return (
                              <div
                                className="ai-combination-item"
                                key={
                                  food.id ||
                                  `${food.name}-${index}`
                                }
                              >
                                <span>
                                  {food.name} × {quantity}
                                </span>

                                <strong>
                                  {formatPrice(
                                    food.price * quantity
                                  )}
                                </strong>
                              </div>
                            );
                          }
                        )}

                        {message.total !== undefined && (
                          <div className="ai-combination-total">
                            <span>Total</span>

                            <strong>
                              {formatPrice(message.total)}
                            </strong>
                          </div>
                        )}

                        {message.remaining !== undefined && (
                          <p className="ai-combination-remaining">
                            Remaining:{" "}
                            {formatPrice(message.remaining)}
                          </p>
                        )}

                        <button
                          type="button"
                          className="ai-add-combination-btn"
                          onClick={() =>
                            addCombinationToCart(
                              message.combination
                            )
                          }
                          disabled={addedCombination}
                        >
                          {addedCombination
                            ? "Added to Cart ✓"
                            : "Add Entire Combination to Cart"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="ai-message-row ai-assistant-row">
                  <div className="ai-small-avatar">
                    🤖
                  </div>

                  <div className="ai-message-bubble ai-assistant-message ai-typing">
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <div className="ai-quick-suggestions">
              <p>Try asking:</p>

              <div className="ai-suggestion-list">
                {quickSuggestions.map((suggestion) => (
                  <button
                    type="button"
                    key={suggestion}
                    onClick={() => sendMessage(suggestion)}
                    disabled={loading}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>

            <div className="ai-input-area">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(event) =>
                  setInput(event.target.value)
                }
                onKeyDown={handleKeyDown}
                placeholder="Ask me anything about FourCheez..."
                disabled={loading}
              />

              <button
                type="button"
                className={`ai-voice-btn ${
                  listening ? "ai-listening" : ""
                }`}
                onClick={startVoiceRecognition}
                title="Voice search"
                disabled={loading}
              >
                {listening ? "🔴" : "🎤"}
              </button>

              <button
                type="button"
                className="ai-send-btn"
                onClick={() => sendMessage()}
                disabled={!input.trim() || loading}
              >
                Send
              </button>
            </div>

            {listening && (
              <p className="ai-listening-text">
                Listening... Speak now.
              </p>
            )}
          </div>

          <aside className="ai-sidebar">
            <div className="ai-sidebar-card">
              <h3>🍔 About FourCheez</h3>

              <p>
                Your favorite destination for delicious
                cheesy meals, burgers, pizzas, pasta, sides,
                and more.
              </p>

              <Link to="/menu">
                Browse Full Menu →
              </Link>
            </div>

            <div className="ai-sidebar-card">
              <h3>✨ Personalized Recommendations</h3>

              <p>
                Get food recommendations based on your
                previous orders.
              </p>

              <button
                type="button"
                onClick={() =>
                  sendMessage(
                    "Recommend food based on my previous orders"
                  )
                }
                disabled={loading}
              >
                Get My Recommendations
              </button>

              {personalizedInfo && (
                <p className="ai-sidebar-info">
                  {personalizedInfo}
                </p>
              )}

              {personalizedFoods.length > 0 && (
                <RecommendationList
                  foods={personalizedFoods}
                  onAdd={addFoodToCart}
                  addedFoodIds={addedFoodIds}
                />
              )}
            </div>

            <div className="ai-sidebar-card">
              <h3>💰 Budget Recommendations</h3>

              <p>
                Tell me your budget and I'll find food
                combinations for you.
              </p>

              <button
                type="button"
                onClick={() =>
                  sendMessage(
                    "Suggest a combination under ৳500"
                  )
                }
                disabled={loading}
              >
                Find Food Under ৳500
              </button>

              {budgetInfo && (
                <p className="ai-sidebar-info">
                  {budgetInfo}
                </p>
              )}

              {budgetFoods.length > 0 && (
                <RecommendationList
                  foods={budgetFoods}
                  onAdd={addFoodToCart}
                  addedFoodIds={addedFoodIds}
                />
              )}
            </div>

            <div className="ai-sidebar-card">
              <h3>📦 Track Your Order</h3>

              <p>
                Ask me about your latest order, food items,
                payment, or order progress.
              </p>

              <button
                type="button"
                onClick={() =>
                  sendMessage(
                    "What is the status of my latest order?"
                  )
                }
                disabled={loading}
              >
                Check Latest Order
              </button>

              <Link to="/orders">
                View My Orders →
              </Link>
            </div>

            {menuLoading && (
              <div className="ai-sidebar-card">
                Loading menu...
              </div>
            )}

            {menuError && (
              <div className="ai-sidebar-card">
                <p>{menuError}</p>

                <button
                  type="button"
                  onClick={loadMenu}
                >
                  Try Again
                </button>
              </div>
            )}
          </aside>
        </div>

        <div className="ai-assistant-footer">
          <p>
            FourCheez Chef Assistant · Powered by Gemini
          </p>

          <p>
            Your conversation memory lasts until you start
            a new chat or leave this page.
          </p>

          <p>
            AI responses may occasionally be inaccurate.
            Please confirm important order details.
          </p>
        </div>
      </div>
    </div>
  );
}

export default AIAssistant;
