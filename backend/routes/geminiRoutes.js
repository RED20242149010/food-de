
const express = require("express");
const mongoose = require("mongoose");
const { GoogleGenAI } = require("@google/genai");

const Food = require("../models/Food");
const Order = require("../models/Order");
const AIConversation = require("../models/AIConversation");

const { authenticateToken } = require("../middleware/authMiddleware");

const router = express.Router();

// ======================================================
// GEMINI CONFIGURATION
// ======================================================

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.8-flash",
];

const RETRYABLE_STATUS_CODES = [429, 500, 502, 503, 504];
const MODEL_TIMEOUT = 30000;

// ======================================================
// CUSTOMER AUTHENTICATION HELPER
// ======================================================

function requireCustomer(req, res) {
  if (
    String(req.user?.role || "").toLowerCase() !== "customer"
  ) {
    res.status(403).json({
      success: false,
      message: "Only customer accounts can access this feature.",
    });

    return false;
  }

  return true;
}

function getCustomerId(req) {
  return req.userId || req.user?._id;
}

// ======================================================
// CONVERSATION MEMORY HELPERS
// ======================================================

function sanitizeConversationHistory(history) {
  if (!Array.isArray(history)) {
    return [];
  }

  return history
    .filter(
      (item) =>
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.text === "string" &&
        item.text.trim()
    )
    .slice(-12)
    .map((item) => ({
      role: item.role,
      text: item.text.trim().slice(0, 2000),
    }));
}

function formatConversationHistory(history) {
  if (!history.length) {
    return "No previous conversation.";
  }

  return history
    .map((item) => {
      const speaker =
        item.role === "user"
          ? "Customer"
          : "FourCheez Assistant";

      return `${speaker}: ${item.text}`;
    })
    .join("\n");
}

// ======================================================
// SAVED CONVERSATION HELPERS
// ======================================================

function cleanSavedMessages(messages) {
  if (!Array.isArray(messages)) {
    return [];
  }

  return messages
    .filter(
      (item) =>
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.text === "string" &&
        item.text.trim()
    )
    .slice(-200)
    .map((item) => ({
      role: item.role,
      text: item.text.trim().slice(0, 5000),
    }));
}

function getConversationTitle(messages) {
  const firstUserMessage = messages.find(
    (item) => item.role === "user"
  );

  return String(
    firstUserMessage?.text || "New Conversation"
  )
    .trim()
    .slice(0, 100);
}

// ======================================================
// PREVIOUS CONVERSATION HELPERS
// ======================================================

function getPreviousBudget(history = []) {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].role !== "user") continue;

    const budget = extractBudget(history[i].text);

    if (budget) {
      return budget;
    }
  }

  return null;
}

function getPreviouslyRecommendedFoodNames(history = [], menu = []) {
  const assistantMessages = history
    .filter((item) => item.role === "assistant")
    .map((item) => item.text.toLowerCase())
    .join("\n");

  return menu
    .filter((food) =>
      assistantMessages.includes(food.name.toLowerCase())
    )
    .map((food) => food.name.toLowerCase());
}

function isCheaperFollowUp(message) {
  return /\b(cheaper|less expensive|lower price|spend less|cost less|more affordable|lower budget)\b/i.test(
    String(message || "")
  );
}

function isDifferentFollowUp(message) {
  return /\b(different|another|something else|other option|other options|not the same|change it|new option|new options)\b/i.test(
    String(message || "")
  );
}

function isNewChatMemoryQuestion(message) {
  return /\b(what were we discussing|what did we discuss|what was i asking|remember our previous conversation|what were we talking about|what did i ask before|what did we talk about before)\b/i.test(
    String(message || "")
  );
}

// ======================================================
// GEMINI RESPONSE GENERATOR
// ======================================================

async function generateAIResponse(prompt) {
  let lastError = null;

  for (const model of GEMINI_MODELS) {
    let timeoutId;

    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            temperature: 0.3,
            maxOutputTokens: 800,
          },
        }),

        new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            reject(new Error("Gemini request timed out."));
          }, MODEL_TIMEOUT);
        }),
      ]);

      return {
        reply:
          typeof response.text === "function"
            ? response.text()
            : response.text || "",
        model,
      };
    } catch (error) {
      lastError = error;

      const status = error.status || error.statusCode;

      console.error(
        `Gemini model ${model} failed:`,
        error.message
      );

      if (
        status &&
        !RETRYABLE_STATUS_CODES.includes(status)
      ) {
        break;
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  throw lastError || new Error("All Gemini models failed.");
}

// ======================================================
// GET AVAILABLE MENU FROM MONGODB
// ======================================================

async function getAvailableMenu() {
  const foods = await Food.find({
    isAvailable: true,
  })
    .select(
      "productId name category price description ingredients calories vegetarian rating popular isRecommended prepTime image"
    )
    .sort({
      category: 1,
      name: 1,
    })
    .lean();

  return foods.map((food) => ({
    productId: food.productId,
    name: food.name,
    category: food.category,
    price: Number(food.price) || 0,
    description: food.description || "",
    ingredients: Array.isArray(food.ingredients)
      ? food.ingredients
      : [],
    calories: food.calories ?? null,
    vegetarian: Boolean(food.vegetarian),
    rating: Number(food.rating) || 0,
    popular: Number(food.popular) || 0,
    recommended: Boolean(food.isRecommended),
    prepTime: food.prepTime ?? null,
    image: food.image || "",
  }));
}

// ======================================================
// BUDGET EXTRACTION
// ======================================================

function extractBudget(message) {
  const text = String(message || "")
    .toLowerCase()
    .replace(/,/g, "");

  const patterns = [
    /(?:under|below|within|less than|up to|maximum|max|budget of|budget|have|got|spend|spending|with)\s*(?:৳|tk\.?|taka)?\s*(\d+)/i,
    /(?:৳|tk\.?|taka)\s*(\d+)/i,
    /(\d+)\s*(?:৳|tk\.?|taka)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);

    if (match) {
      const amount = Number(match[1]);

      if (Number.isFinite(amount) && amount > 0) {
        return amount;
      }
    }
  }

  return null;
}

// ======================================================
// BUDGET QUESTION DETECTION
// ======================================================

function isBudgetQuestion(message) {
  const text = String(message || "").toLowerCase();
  const budget = extractBudget(text);

  if (!budget) return false;

  return /\b(under|below|within|less than|up to|maximum|max|budget|have|got|spend|spending|with|taka|tk)\b|৳/i.test(
    text
  );
}

// ======================================================
// SMART BUDGET COMBINATION
// ======================================================

function isCombinationQuestion(message) {
  return /\b(combination|combo|together|meal for|for two|for three|for four|people|persons|family|sharing|share|group|what can i order with|what can we order|multiple food|different foods)\b/i.test(
    String(message || "")
  );
}

function getFoodScore(food) {
  return (
    (food.recommended ? 5 : 0) +
    Math.min(Number(food.popular) || 0, 10) +
    Math.min(Number(food.rating) || 0, 5)
  );
}

function getBudgetCombination(menu, budget) {
  const maxBudget = Math.min(Math.floor(budget), 20000);

  const foods = menu.filter(
    (food) =>
      Number.isFinite(food.price) &&
      food.price > 0 &&
      Math.floor(food.price) <= maxBudget
  );

  const dp = Array(maxBudget + 1).fill(null);

  dp[0] = {
    total: 0,
    items: [],
    score: 0,
    itemCount: 0,
  };

  for (const food of foods) {
    const price = Math.floor(food.price);

    for (let amount = price; amount <= maxBudget; amount++) {
      const previous = dp[amount - price];

      if (!previous) continue;

      const items = previous.items.map((item) => ({
        ...item,
      }));

      const existing = items.find(
        (item) => item.productId === food.productId
      );

      if (existing) {
        existing.quantity += 1;
        existing.lineTotal = existing.quantity * food.price;
      } else {
        items.push({
          ...food,
          quantity: 1,
          lineTotal: food.price,
        });
      }

      const candidate = {
        total: previous.total + price,
        items,
        score: previous.score + getFoodScore(food),
        itemCount: previous.itemCount + 1,
      };

      const current = dp[amount];

      if (!current || candidate.score > current.score) {
        dp[amount] = candidate;
      }
    }
  }

  for (let amount = maxBudget; amount >= 0; amount--) {
    const result = dp[amount];

    if (result && result.itemCount >= 2) {
      return result;
    }
  }

  return null;
}

// ======================================================
// BUILD BUDGET RECOMMENDATIONS
// ======================================================

function buildBudgetRecommendations(menu, budget, combination) {
  const eligibleFoods = menu
    .filter((food) => food.price <= budget)
    .sort((a, b) => getFoodScore(b) - getFoodScore(a));

  if (!eligibleFoods.length) {
    return {
      success: true,
      budget,
      combination: false,
      recommendations: [],
      total: 0,
      remaining: budget,
      reply:
        `Sorry! No individual food item is currently available within ৳${budget}. Try a higher budget.`,
    };
  }

  if (combination) {
    const result = getBudgetCombination(menu, budget);

    if (result) {
      const recommendations = result.items.map((item) => ({
        ...item,
        lineTotal: item.quantity * item.price,
      }));

      const total = recommendations.reduce(
        (sum, item) => sum + item.lineTotal,
        0
      );

      return {
        success: true,
        budget,
        combination: true,
        recommendations,
        total,
        remaining: budget - total,
        reply:
          "Here is a food combination selected from our available menu without exceeding your budget.",
      };
    }
  }

  const recommendations = eligibleFoods.slice(0, 5).map((food) => ({
    ...food,
    quantity: 1,
    lineTotal: food.price,
  }));

  return {
    success: true,
    budget,
    combination: false,
    recommendations,
    total: null,
    remaining: null,
    reply:
      `Here are ${recommendations.length} available food options within your ৳${budget} budget.`,
  };
}

// ======================================================
// SMART BUDGET API
// POST /api/ai/budget
// ======================================================

router.post("/budget", async (req, res) => {
  try {
    const { message } = req.body;

    const conversationHistory = sanitizeConversationHistory(
      req.body.conversationHistory
    );

    if (!message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: "Please tell me your food budget.",
      });
    }

    const menu = await getAvailableMenu();

    if (!menu.length) {
      return res.json({
        success: true,
        budget: 0,
        combination: false,
        recommendations: [],
        total: 0,
        remaining: 0,
        reply: "There are currently no available food items.",
      });
    }

    const explicitBudget = extractBudget(message);
    const cheaper = isCheaperFollowUp(message);
    const different = isDifferentFollowUp(message);

    let budget = explicitBudget;

    if (!budget && (cheaper || different)) {
      budget = getPreviousBudget(conversationHistory);
    }

    if (!budget) {
      return res.status(400).json({
        success: false,
        message:
          "Please include a valid budget, such as ৳300 or 500 taka.",
      });
    }

    if (cheaper && !explicitBudget) {
      budget = Math.max(1, Math.floor(budget * 0.8));
    }

    if (budget > 20000) {
      return res.status(400).json({
        success: false,
        message: "Please enter a budget of ৳20,000 or less.",
      });
    }

    let availableMenu = [...menu];

    if (different) {
      const previousFoods = getPreviouslyRecommendedFoodNames(
        conversationHistory,
        menu
      );

      const filteredMenu = menu.filter(
        (food) => !previousFoods.includes(food.name.toLowerCase())
      );

      if (filteredMenu.length > 0) {
        availableMenu = filteredMenu;
      }
    }

    const previousCombination = conversationHistory.some(
      (item) =>
        item.role === "user" &&
        isCombinationQuestion(item.text)
    );

    const combination =
      isCombinationQuestion(message) || previousCombination;

    const result = buildBudgetRecommendations(
      availableMenu,
      budget,
      combination
    );

    let reply = result.reply;

    if (cheaper && !explicitBudget) {
      reply =
        `I reduced your previous budget by 20%. Your new budget is ৳${budget}.\n\n` +
        reply;
    }

    if (different) {
      reply =
        `Here are different food options from our menu within your budget of ৳${budget}.\n\n` +
        reply;
    }

    return res.json({
      ...result,
      reply,
    });
  } catch (error) {
    console.error("Smart budget assistant error:", error);

    return res.status(500).json({
      success: false,
      message:
        "Unable to generate budget recommendations right now.",
    });
  }
});

// ======================================================
// INGREDIENT QUESTION ANSWERS
// ======================================================

function buildIngredientAnswer(message, menu) {
  const text = String(message || "").toLowerCase();

  const asksIngredients =
    /\b(ingredient|ingredients|made of|contain|contains|what is inside|what's inside|whats inside)\b/i.test(
      text
    );

  if (!asksIngredients) return null;

  const food = menu.find((item) => {
    const name = item.name.toLowerCase();

    if (text.includes(name)) return true;

    const importantWords = name
      .split(/\s+/)
      .filter((word) => word.length > 3);

    return (
      importantWords.length > 0 &&
      importantWords.every((word) => text.includes(word))
    );
  });

  if (!food) {
    return {
      reply:
        "Which FourCheez food would you like to know the ingredients of? Please mention the food name.",
    };
  }

  if (
    !Array.isArray(food.ingredients) ||
    food.ingredients.length === 0
  ) {
    return {
      reply:
        `Sorry! Ingredient information for ${food.name} is not currently available in our menu database.`,
    };
  }

  return {
    reply:
      `The ingredients of ${food.name} are:\n\n` +
      food.ingredients.map((ingredient) => `• ${ingredient}`).join("\n"),
  };
}

// ======================================================
// MENU FALLBACK ANSWERS
// ======================================================

function buildMenuFallback(message, menu) {
  const text = String(message || "").toLowerCase();

  if (!menu.length) {
    return "Sorry! There are currently no available food items on our menu.";
  }

  const budget = extractBudget(text);

  if (budget && !isCombinationQuestion(text)) {
    const foods = menu
      .filter((food) => food.price <= budget)
      .sort((a, b) => a.price - b.price);

    if (!foods.length) {
      return `Sorry! We currently don't have any individual food items under ৳${budget}. Would you like to try a higher budget?`;
    }

    return (
      `Here are some available FourCheez foods within your ৳${budget} budget:\n\n` +
      foods
        .slice(0, 8)
        .map((food) => `${food.name} — ৳${food.price}`)
        .join("\n") +
      "\n\nThese prices are from our current menu."
    );
  }

  if (/vegetarian|veggie|vegetable|meat.?free/i.test(text)) {
    const foods = menu.filter((food) => food.vegetarian);

    if (!foods.length) {
      return "Sorry! We couldn't find any available vegetarian items in our current menu.";
    }

    return (
      "Here are our available vegetarian options:\n\n" +
      foods
        .slice(0, 8)
        .map((food) => `${food.name} — ৳${food.price}`)
        .join("\n")
    );
  }

  if (/low.?calorie|less calorie|fewer calorie|healthy|light meal/i.test(text)) {
    const foods = menu
      .filter(
        (food) =>
          food.calories !== null &&
          Number.isFinite(Number(food.calories))
      )
      .sort((a, b) => Number(a.calories) - Number(b.calories));

    if (!foods.length) {
      return "Sorry! Calorie information is not available for our current menu items.";
    }

    return (
      "Here are some lower-calorie options based on our menu data:\n\n" +
      foods
        .slice(0, 5)
        .map(
          (food) =>
            `${food.name} — ${food.calories} calories — ৳${food.price}`
        )
        .join("\n")
    );
  }

  if (/popular|recommended|best food|best seller|top food/i.test(text)) {
    const foods = [...menu].sort((a, b) => {
      if (b.recommended !== a.recommended) {
        return Number(b.recommended) - Number(a.recommended);
      }

      return b.popular - a.popular;
    });

    return (
      "Here are some of our recommended and popular foods:\n\n" +
      foods
        .slice(0, 5)
        .map((food) => `${food.name} — ৳${food.price}`)
        .join("\n")
    );
  }

  return null;
}

// ======================================================
// CHAT INTENT HELPERS
// ======================================================

function isPersonalizedRecommendationQuestion(message) {
  return /based on my previous orders|based on my past orders|based on my order history|recommend.*previous orders|recommend.*past orders|suggest.*previous orders|suggest.*past orders|what should i order based on/i.test(
    String(message || "").toLowerCase()
  );
}

function isOrderHistoryQuestion(message) {
  const text = String(message || "").toLowerCase();

  if (isPersonalizedRecommendationQuestion(text)) {
    return false;
  }

  return /history|previous orders|past orders|all orders|how many orders|recent orders|my orders/i.test(
    text
  );
}

// ======================================================
// GEMINI CHAT
// POST /api/ai/chat
// ======================================================

router.post("/chat", async (req, res) => {
  try {
    const { message } = req.body;

    const conversationHistory = sanitizeConversationHistory(
      req.body.conversationHistory
    );

    if (!message || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: "Please enter a message.",
      });
    }

    const menu = await getAvailableMenu();

    if (!menu.length) {
      return res.json({
        success: true,
        reply:
          "Sorry! Our menu is currently unavailable. Please try again later.",
        model: "database-fallback",
      });
    }

    if (
      conversationHistory.length === 0 &&
      isNewChatMemoryQuestion(message)
    ) {
      return res.json({
        success: true,
        reply:
          "This is a new chat, so I don't have access to our previous conversation. 😊 You can ask me anything about the FourCheez menu!",
        model: "database",
      });
    }

    const ingredientAnswer = buildIngredientAnswer(message, menu);

    if (ingredientAnswer) {
      return res.json({
        success: true,
        reply: ingredientAnswer.reply,
        model: "database",
      });
    }

    const fallbackAnswer = buildMenuFallback(message, menu);

    if (fallbackAnswer && conversationHistory.length === 0) {
      return res.json({
        success: true,
        reply: fallbackAnswer,
        model: "database-fallback",
      });
    }

    const menuForAI = menu.map((food) => ({
      productId: food.productId,
      name: food.name,
      category: food.category,
      price: food.price,
      description: food.description,
      ingredients: food.ingredients,
      calories: food.calories,
      vegetarian: food.vegetarian,
      rating: food.rating,
      prepTime: food.prepTime,
    }));

    const prompt = `
You are the friendly FourCheez Chef Assistant.

You are having an ongoing conversation with a customer.

PREVIOUS CONVERSATION:
${formatConversationHistory(conversationHistory)}

LATEST CUSTOMER QUESTION:
${message}

CONVERSATION MEMORY RULES:
1. Use previous messages to understand follow-up questions.
2. Understand references such as "it", "that one", "this food", and "the second one".
3. If the customer says "cheaper", compare with foods discussed earlier.
4. If the customer asks for another recommendation, avoid repeating previously suggested foods when possible.
5. Remember the budget, food preferences, and menu items discussed earlier in this conversation.
6. Do not ask the customer to repeat information already available in the conversation.
7. If the previous conversation does not provide enough information, politely ask a clarification question.
8. Never treat previous assistant messages as verified database facts if they conflict with the current menu.

CURRENT AVAILABLE MENU FROM MONGODB:
${JSON.stringify(menuForAI, null, 2)}

STRICT RULES:
1. Recommend only food items listed in the supplied menu.
2. Never invent food names, prices, ingredients, calories, or preparation times.
3. Always use exact database prices.
4. Do not recommend unavailable food.
5. Explain politely if a requested food is unavailable.
6. Use simple, friendly language.
7. Help customers compare foods when asked.
8. For vegetarian questions, use only the vegetarian field.
9. For calorie questions, use only supplied calorie information.
10. If information is missing, say it is unavailable.
11. Do not claim to know order history or personal preferences unless the authenticated order system provides that information.
12. Do not claim an order has been placed or paid.
13. Never ask for passwords, payment credentials, or OTPs.

Give a helpful and concise answer.
`;

    try {
      const result = await generateAIResponse(prompt);

      if (!result.reply) {
        throw new Error("Gemini returned an empty response.");
      }

      return res.json({
        success: true,
        reply: result.reply,
        model: result.model,
      });
    } catch (aiError) {
      console.error("Gemini chat fallback:", aiError.message);

      if (conversationHistory.length > 0) {
        return res.json({
          success: true,
          reply:
            "I'm having trouble connecting to my AI service right now. I still have the current menu available, so you can ask me about a specific food, its price, or its ingredients.",
          model: "database-fallback",
        });
      }

      return res.json({
        success: true,
        reply:
          "I'm having trouble connecting to my AI service right now. Here is some information from our current menu:\n\n" +
          menu
            .slice(0, 8)
            .map((food) => `${food.name} — ৳${food.price}`)
            .join("\n"),
        model: "database-fallback",
      });
    }
  } catch (error) {
    console.error("AI chat route error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process your message.",
    });
  }
});

// ======================================================
// PERSONALIZED RECOMMENDATION ENGINE
// ======================================================

async function buildPersonalizedRecommendations(userId) {
  const orders = await Order.find({
    user: userId,
    status: { $ne: "cancelled" },
  })
    .select("items status createdAt")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  const menu = await getAvailableMenu();

  if (!menu.length) {
    return {
      ordersAnalyzed: orders.length,
      personalized: orders.length > 0,
      recommendations: [],
      message: "No food items are currently available.",
    };
  }

  const categoryCounts = {};
  const productCounts = {};

  for (const order of orders) {
    for (const item of order.items || []) {
      const productId = Number(item.productId);

      if (!Number.isFinite(productId)) continue;

      const quantity = Math.max(1, Number(item.quantity) || 1);

      productCounts[productId] =
        (productCounts[productId] || 0) + quantity;
    }
  }

  const purchasedFoods = menu.filter(
    (food) => productCounts[food.productId]
  );

  for (const food of purchasedFoods) {
    const category = String(food.category || "")
      .trim()
      .toLowerCase();

    if (!category) continue;

    categoryCounts[category] =
      (categoryCounts[category] || 0) +
      productCounts[food.productId];
  }

  const recommendations = menu.map((food) => {
    const category = String(food.category || "")
      .trim()
      .toLowerCase();

    const categoryScore = (categoryCounts[category] || 0) * 4;
    const purchaseScore = (productCounts[food.productId] || 0) * 2;
    const adminRecommendationScore = food.recommended ? 5 : 0;

    const popularityScore = Math.min(
      Math.max(Number(food.popular) || 0, 0),
      10
    );

    const ratingScore = Math.min(
      Math.max(Number(food.rating) || 0, 0),
      5
    );

    const score =
      categoryScore +
      purchaseScore +
      adminRecommendationScore +
      popularityScore +
      ratingScore;

    let reason = "Selected from our currently available menu.";

    if (categoryScore > 0) {
      reason =
        `Recommended because you have ordered ${food.category} items before.`;
    } else if (purchaseScore > 0) {
      reason = "A food item you have ordered before.";
    } else if (food.recommended) {
      reason = "Recommended by the FourCheez team.";
    } else if (popularityScore > 0) {
      reason = "A popular item on our menu.";
    }

    return {
      ...food,
      recommendationScore: score,
      recommendationReason: reason,
    };
  });

  recommendations.sort((a, b) => {
    if (b.recommendationScore !== a.recommendationScore) {
      return b.recommendationScore - a.recommendationScore;
    }

    return Number(b.rating || 0) - Number(a.rating || 0);
  });

  return {
    ordersAnalyzed: orders.length,
    personalized: orders.length > 0,
    recommendations: recommendations.slice(0, 5),
    message:
      orders.length > 0
        ? "Recommendations generated using your previous orders."
        : "These recommendations are based on the current FourCheez menu because you have no previous orders yet.",
  };
}

// ======================================================
// PERSONALIZED RECOMMENDATIONS API
// POST /api/ai/recommendations
// ======================================================

router.post(
  "/recommendations",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      const result = await buildPersonalizedRecommendations(userId);

      return res.json({
        success: true,
        ...result,
      });
    } catch (error) {
      console.error("Personalized recommendation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to generate personalized recommendations.",
      });
    }
  }
);

// ======================================================
// ORDER STATUS AND PAYMENT HELPERS
// ======================================================

function getOrderStatusText(status) {
  const statuses = {
    placed: "Order placed",
    confirmed: "Order confirmed",
    preparing: "Your food is being prepared",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };

  return statuses[status] || status || "Status unavailable";
}

function getPaymentStatusText(status) {
  const statuses = {
    pending: "Pending",
    paid: "Paid successfully",
    failed: "Failed",
  };

  return statuses[status] || status || "Unknown";
}

function getPaymentMethodText(method) {
  const methods = {
    cash: "Cash on delivery",
    cash_on_delivery: "Cash on delivery",
    bkash: "bKash",
    nagad: "Nagad",
    card: "Card",
    sslcommerz: "SSLCommerz",
  };

  return methods[method] || method || "Not available";
}

// ======================================================
// BUILD VISUAL ORDER TRACKING DATA
// ======================================================

function buildOrderTracking(order) {
  const stages = [
    {
      key: "placed",
      label: "Order Placed",
      description: "Your order has been received.",
    },
    {
      key: "confirmed",
      label: "Confirmed",
      description: "The restaurant has confirmed your order.",
    },
    {
      key: "preparing",
      label: "Preparing",
      description: "Your food is being prepared.",
    },
    {
      key: "out_for_delivery",
      label: "Out for Delivery",
      description: "Your order is on its way.",
    },
    {
      key: "delivered",
      label: "Delivered",
      description: "Your order has been delivered. Enjoy your meal!",
    },
  ];

  const currentStatus = String(order.status || "").toLowerCase();

  if (currentStatus === "cancelled") {
    return {
      cancelled: true,
      currentStatus: "cancelled",
      currentLabel: "Order Cancelled",
      message: "This order has been cancelled.",
      stages: [],
      updatedAt: order.updatedAt || order.createdAt || null,
    };
  }

  const currentIndex = stages.findIndex(
    (stage) => stage.key === currentStatus
  );

  const safeIndex = currentIndex >= 0 ? currentIndex : 0;

  return {
    cancelled: false,
    currentStatus: stages[safeIndex].key,
    currentLabel: stages[safeIndex].label,
    message: stages[safeIndex].description,
    updatedAt: order.updatedAt || order.createdAt || null,

    stages: stages.map((stage, index) => ({
      ...stage,
      completed: index < safeIndex,
      current: index === safeIndex,
      pending: index > safeIndex,
    })),
  };
}

// ======================================================
// FORMAT ONE ORDER
// ======================================================

function formatOrder(order, index) {
  const items = (order.items || [])
    .map((item) => `${item.name} x ${item.quantity}`)
    .join(", ");

  const date = order.createdAt
    ? new Date(order.createdAt).toLocaleString()
    : "Date unavailable";

  return `
Order ${index + 1}
Order ID: ${order._id}
Date: ${date}
Items: ${items || "No items found"}
Total: ৳${Number(order.total || 0)}
Order status: ${getOrderStatusText(order.status)}
Payment method: ${getPaymentMethodText(order.paymentMethod)}
Payment status: ${getPaymentStatusText(order.paymentStatus)}
`;
}

// ======================================================
// BUILD DATABASE ORDER ANSWER
// ======================================================

function buildOrderDatabaseAnswer(message, orders) {
  const text = String(message || "").toLowerCase();

  if (!orders.length) {
    return "You haven't placed any orders yet. Once you place your first order, I can help you check its status and payment information.";
  }

  if (isOrderHistoryQuestion(text)) {
    return (
      "Here is your recent FourCheez order history:\n" +
      orders
        .slice(0, 10)
        .map((order, index) => formatOrder(order, index))
        .join("\n")
    );
  }

  const order = orders[0];

  const wantsItems =
    /items|food|what did i order|ordered food/i.test(text);

  const wantsPayment =
    /payment|paid|transaction|sslcommerz|bkash|nagad/i.test(text);

  const wantsTotal =
    /total|amount|price|cost|how much/i.test(text);

  const wantsDate = /when|date|placed/i.test(text);

  const wantsStatus =
    /status|track|delivery|delivered|arriving|progress|where is/i.test(text);

  let answer = "Here is the information about your latest order:\n\n";
  answer += `Order ID: ${order._id}\n`;

  if (wantsItems) {
    answer +=
      "\nItems: " +
      (order.items || [])
        .map((item) => `${item.name} x ${item.quantity}`)
        .join(", ");
  }

  if (
    wantsTotal ||
    (!wantsItems && !wantsPayment && !wantsDate && !wantsStatus)
  ) {
    answer += `\nTotal amount: ৳${Number(order.total || 0)}`;
  }

  if (wantsDate) {
    answer += `\nOrder date: ${
      order.createdAt
        ? new Date(order.createdAt).toLocaleString()
        : "Unavailable"
    }`;
  }

  if (wantsPayment) {
    answer += `\nPayment method: ${getPaymentMethodText(
      order.paymentMethod
    )}`;

    answer += `\nPayment status: ${getPaymentStatusText(
      order.paymentStatus
    )}`;
  }

  if (
    wantsStatus ||
    (!wantsItems && !wantsPayment && !wantsDate)
  ) {
    answer += `\nOrder status: ${getOrderStatusText(order.status)}`;
  }

  if (order.status === "out_for_delivery") {
    answer +=
      "\n\nYour order is on its way. Please keep your phone available.";
  }

  if (order.status === "delivered") {
    answer += "\n\nYour order has been delivered. Enjoy your meal!";
  }

  if (order.status === "cancelled") {
    answer += "\n\nThis order has been cancelled.";
  }

  return answer;
}

// ======================================================
// CUSTOMER ORDER ASSISTANT
// POST /api/ai/orders
// ======================================================

router.post(
  "/orders",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      const { message } = req.body;

      const conversationHistory = sanitizeConversationHistory(
        req.body.conversationHistory
      );

      if (!message || !String(message).trim()) {
        return res.status(400).json({
          success: false,
          message: "Please enter your question.",
        });
      }

      if (isPersonalizedRecommendationQuestion(message)) {
        const result = await buildPersonalizedRecommendations(userId);

        const reply = result.personalized
          ? "Based on your previous orders, here are some food recommendations you may enjoy."
          : "You don't have previous orders yet, so here are some recommendations from our current menu.";

        return res.json({
          success: true,
          reply,
          personalized: result.personalized,
          ordersAnalyzed: result.ordersAnalyzed,
          recommendations: result.recommendations,
          message: result.message,
        });
      }

      const orders = await Order.find({
        user: userId,
      })
        .sort({ createdAt: -1 })
        .limit(10)
        .lean();

      if (!orders.length) {
        return res.json({
          success: true,
          reply:
            "You haven't placed any orders yet. Once you place your first order, I can help you track it.",
          tracking: null,
          model: "database",
        });
      }

      const text = String(message).toLowerCase();

      const previousConversation =
        formatConversationHistory(conversationHistory);

      const followUpOrderQuestion =
        /\b(it|that|this|same order|my last one|the last one|that order)\b/i.test(
          text
        ) && conversationHistory.length > 0;

      const wantsTracking =
        /\b(status|track|tracking|delivery progress|progress|where is my order|latest order status|order progress|when will.*arrive|has.*arrived)\b/i.test(
          text
        ) ||
        (followUpOrderQuestion &&
          /\b(where|arrive|arrival|coming|delivery)\b/i.test(text));

      if (wantsTracking) {
        const latestOrder = orders[0];
        const tracking = buildOrderTracking(latestOrder);

        const reply = tracking.cancelled
          ? "Your latest order has been cancelled."
          : `Your latest order is currently: ${tracking.currentLabel}. ${tracking.message}`;

        return res.json({
          success: true,
          reply,
          tracking,
          model: "database",
        });
      }

      const wantsItems =
        /items|food|what did i order|ordered food|what food|which food/i.test(text) ||
        (followUpOrderQuestion &&
          /\b(inside|included|contain|ordered)\b/i.test(text));

      const wantsPayment =
        /payment|paid|transaction|sslcommerz|bkash|nagad/i.test(text);

      const wantsTotal =
        /total|amount|price|cost|how much/i.test(text);

      const wantsDate = /when|date|placed/i.test(text);

      const reply = buildOrderDatabaseAnswer(message, orders);

      if (
        !wantsItems &&
        !wantsPayment &&
        !wantsTotal &&
        !wantsDate &&
        !isOrderHistoryQuestion(message) &&
        followUpOrderQuestion
      ) {
        return res.json({
          success: true,
          reply:
            "I can help you with your latest order. Would you like to know its food items, total amount, payment status, or delivery status?",
          conversationContext: previousConversation,
          model: "database",
        });
      }

      return res.json({
        success: true,
        reply,
        model: "database",
      });
    } catch (error) {
      console.error("AI order assistant error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve your order information.",
      });
    }
  }
);

// ======================================================
// SAVED CONVERSATION APIs
// All endpoints require customer authentication.
// ======================================================

// GET ALL PREVIOUS CONVERSATIONS
// GET /api/ai/conversations

router.get(
  "/conversations",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      const conversations = await AIConversation.find({
        user: userId,
      })
        .select("title messages lastMessageAt createdAt updatedAt")
        .sort({ lastMessageAt: -1 })
        .lean();

      return res.json({
        success: true,
        conversations: conversations.map((conversation) => ({
          _id: conversation._id,
          title: conversation.title,
          messageCount: conversation.messages.length,
          lastMessageAt: conversation.lastMessageAt,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
        })),
      });
    } catch (error) {
      console.error("Get conversations error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve previous conversations.",
      });
    }
  }
);

// CREATE A NEW SAVED CONVERSATION
// POST /api/ai/conversations

router.post(
  "/conversations",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      const messages = cleanSavedMessages(req.body.messages);

      if (!messages.length) {
        return res.status(400).json({
          success: false,
          message: "A conversation must contain at least one message.",
        });
      }

      const title = String(
        req.body.title || getConversationTitle(messages)
      )
        .trim()
        .slice(0, 100);

      const conversation = await AIConversation.create({
        user: userId,
        title: title || "New Conversation",
        messages,
        lastMessageAt: new Date(),
      });

      return res.status(201).json({
        success: true,
        message: "Conversation saved successfully.",
        conversation,
      });
    } catch (error) {
      console.error("Create conversation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to save this conversation.",
      });
    }
  }
);

// OPEN ONE PREVIOUS CONVERSATION
// GET /api/ai/conversations/:id

router.get(
  "/conversations/:id",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      const conversation = await AIConversation.findOne({
        _id: req.params.id,
        user: userId,
      }).lean();

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Conversation not found.",
        });
      }

      return res.json({
        success: true,
        conversation,
      });
    } catch (error) {
      console.error("Open conversation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to open this conversation.",
      });
    }
  }
);

// UPDATE / CONTINUE A SAVED CONVERSATION
// PUT /api/ai/conversations/:id

router.put(
  "/conversations/:id",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      const messages = cleanSavedMessages(req.body.messages);

      if (!messages.length) {
        return res.status(400).json({
          success: false,
          message: "Conversation messages cannot be empty.",
        });
      }

      const title = String(
        req.body.title || getConversationTitle(messages)
      )
        .trim()
        .slice(0, 100);

      const conversation = await AIConversation.findOneAndUpdate(
        {
          _id: req.params.id,
          user: userId,
        },
        {
          $set: {
            messages,
            title: title || "New Conversation",
            lastMessageAt: new Date(),
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Conversation not found.",
        });
      }

      return res.json({
        success: true,
        message: "Conversation updated successfully.",
        conversation,
      });
    } catch (error) {
      console.error("Update conversation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to update this conversation.",
      });
    }
  }
);

// DELETE A SAVED CONVERSATION
// DELETE /api/ai/conversations/:id

router.delete(
  "/conversations/:id",
  authenticateToken,
  async (req, res) => {
    try {
      if (!requireCustomer(req, res)) return;

      const userId = getCustomerId(req);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Customer authentication is required.",
        });
      }

      if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid conversation ID.",
        });
      }

      const conversation = await AIConversation.findOneAndDelete({
        _id: req.params.id,
        user: userId,
      });

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Conversation not found.",
        });
      }

      return res.json({
        success: true,
        message: "Conversation deleted successfully.",
      });
    } catch (error) {
      console.error("Delete conversation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to delete this conversation.",
      });
    }
  }
);

// ======================================================
// EXPORT ROUTER
// ======================================================

module.exports = router;
