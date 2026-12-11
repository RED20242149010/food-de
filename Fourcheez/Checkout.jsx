
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCart } from "../../context/CartTemp";
import "./Checkout.css";

import goldenWedges from "../../assets/Golden Cheezy Wedges.png";
import gardenSalad from "../../assets/garden-salad.png";

const API_URL = "http://localhost:5000";

const defaultAddress = {
  area: "Khulna New Market Area",
  street:
    "Flat 3B, building 14, Road 2, New Market residential area, Khulna",
  contact: "Sajid Ahmed",
  phone: "+880 1819-246810",
};

function Checkout() {
  const { cart, cartTotal, clearCart } = useCart();
  const navigate = useNavigate();

  const [fulfillment, setFulfillment] = useState("delivery");
  const [payment, setPayment] = useState("cash");
  const [address, setAddress] = useState(defaultAddress);

  const [notes, setNotes] = useState(
    "Please bring extra napkins. Call me when you reach the building."
  );

  // Coupon states
  const [promoInput, setPromoInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [discount, setDiscount] = useState(0);
  const [promoMessage, setPromoMessage] = useState("");
  const [isValidatingPromo, setIsValidatingPromo] =
    useState(false);

  const [editingArea, setEditingArea] = useState(false);
  const [orderPlaced, setOrderPlaced] = useState(false);

  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");

  // An order ID here means the payment session creation
  // was uncertain. The customer should check the order
  // before trying to create another payment.
  const [paymentCheckOrderId, setPaymentCheckOrderId] =
    useState("");

  // =====================================================
  // PRICE CALCULATIONS
  // These are display estimates only.
  // Backend recalculates all amounts from MongoDB.
  // =====================================================

  const subtotal = Number(cartTotal) || 0;

  const deliveryFee = fulfillment === "delivery" ? 30 : 0;
  const tax = subtotal > 0 ? 15 : 0;

  const grandTotal = Math.max(
    0,
    subtotal + deliveryFee + tax - discount
  );

  const formatPrice = (price) =>
    `৳${Number(price || 0).toLocaleString("en-BD")}`;

  // =====================================================
  // GET CUSTOMER TOKEN
  // =====================================================

  const getCustomerToken = () => {
    return (
      localStorage.getItem("token") ||
      sessionStorage.getItem("token")
    );
  };

  // =====================================================
  // APPLY COUPON USING BACKEND
  // =====================================================

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();

    if (!code) {
      setPromoMessage("Please enter a coupon code.");
      return;
    }

    if (subtotal <= 0) {
      setPromoMessage("Your cart is empty.");
      return;
    }

    const token = getCustomerToken();

    if (!token) {
      alert("Please sign in before applying a coupon.");
      navigate("/signin");
      return;
    }

    setIsValidatingPromo(true);
    setPromoMessage("");

    try {
      const response = await fetch(
        `${API_URL}/api/orders/validate-coupon`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            promoCode: code,
            subtotal: Number(subtotal),
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Unable to apply coupon."
        );
      }

      setAppliedCoupon(result.coupon);
      setDiscount(Number(result.discount) || 0);

      setPromoMessage(
        `${formatPrice(result.discount)} saved! Coupon ${result.coupon.code} applied successfully.`
      );
    } catch (error) {
      console.error("COUPON VALIDATION ERROR:", error);

      setAppliedCoupon(null);
      setDiscount(0);

      setPromoMessage(
        error.message || "Unable to validate coupon."
      );
    } finally {
      setIsValidatingPromo(false);
    }
  };

  // =====================================================
  // REMOVE COUPON
  // =====================================================

  const removePromo = () => {
    setAppliedCoupon(null);
    setDiscount(0);
    setPromoInput("");
    setPromoMessage("");
  };

  // =====================================================
  // UPDATE DELIVERY ADDRESS
  // =====================================================

  const updateAddress = (field, value) => {
    setAddress((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  // =====================================================
  // PREPARE ORDER DATA
  // Backend uses productId and quantity to retrieve
  // trusted product information from MongoDB.
  // =====================================================

  const prepareOrderData = () => {
    return {
      fulfillment,

      items: cart.map((item) => ({
        productId: Number(item.id),
        quantity: Number(item.quantity),
      })),

      deliveryAddress: {
        fullName: address.contact.trim(),
        phone: address.phone.trim(),

        address:
          fulfillment === "delivery"
            ? address.street.trim()
            : "4Cheez, Khulna New Market, Block B",

        area:
          fulfillment === "delivery"
            ? address.area.trim()
            : "Khulna New Market",

        instructions: notes.trim(),
      },

      promoCode: appliedCoupon
        ? appliedCoupon.code
        : "",
    };
  };

  // =====================================================
  // PLACE ORDER / START ONLINE PAYMENT
  // =====================================================

  const handlePlaceOrder = async (event) => {
    event.preventDefault();

    if (
      cart.length === 0 ||
      isPlacingOrder ||
      paymentCheckOrderId
    ) {
      return;
    }

    setOrderError("");

    const token = getCustomerToken();

    if (!token) {
      alert("Please sign in before placing your order.");
      navigate("/signin");
      return;
    }

    // Validate fulfillment

    if (!["delivery", "pickup"].includes(fulfillment)) {
      setOrderError("Please select a valid fulfillment option.");
      return;
    }

    // Validate delivery details

    if (
      fulfillment === "delivery" &&
      (!address.area.trim() ||
        !address.street.trim() ||
        !address.contact.trim() ||
        !address.phone.trim())
    ) {
      setOrderError(
        "Please complete all delivery address details."
      );
      return;
    }

    // Validate cart items before sending

    const hasInvalidItem = cart.some(
      (item) =>
        !Number.isInteger(Number(item.id)) ||
        Number(item.id) <= 0 ||
        !Number.isInteger(Number(item.quantity)) ||
        Number(item.quantity) <= 0
    );

    if (hasInvalidItem) {
      setOrderError(
        "Your cart contains invalid items. Please update your cart."
      );
      return;
    }

    if (grandTotal <= 0) {
      setOrderError("Your order total is invalid.");
      return;
    }

    setIsPlacingOrder(true);

    try {
      const orderData = prepareOrderData();

      // =================================================
      // CASH ON DELIVERY
      // =================================================

      if (payment === "cash") {
        const codOrderData = {
          ...orderData,
          paymentMethod: "cash_on_delivery",
        };

        const response = await fetch(
          `${API_URL}/api/orders`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(codOrderData),
          }
        );

        const result = await response.json();

        if (!response.ok) {
          if (response.status === 401) {
            throw new Error(
              "Your login session is invalid or expired. Please sign in again."
            );
          }

          throw new Error(
            result.message || "Could not place your order."
          );
        }

        // Clear cart only after COD order is saved.

        clearCart();
        setOrderPlaced(true);

        return;
      }

      // =================================================
      // SSLCOMMERZ ONLINE PAYMENT
      // =================================================

      const paymentData = {
        ...orderData,

        // SSLCommerz hosted checkout handles the
        // actual payment method selection.

        preferredPaymentMethod: payment,
      };

      const response = await fetch(
        `${API_URL}/api/payments/create`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(paymentData),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            "Your login session is invalid or expired. Please sign in again."
          );
        }

        // The backend may return an order ID if it created
        // an order but could not confirm the gateway session.
        // Do not allow another payment attempt immediately.

        if (result.orderId) {
          setPaymentCheckOrderId(String(result.orderId));

          throw new Error(
            `${result.message || "Payment session status is uncertain."} Order reference: ${result.orderId}. Please check My Orders before trying again.`
          );
        }

        throw new Error(
          result.message ||
            "Unable to start your online payment."
        );
      }

      // Validate payment URL

      if (
        !result.paymentUrl ||
        typeof result.paymentUrl !== "string"
      ) {
        if (result.orderId) {
          setPaymentCheckOrderId(String(result.orderId));

          throw new Error(
            `The payment gateway URL was not returned. Your order reference is ${result.orderId}. Please check My Orders before trying again.`
          );
        }

        throw new Error(
          "The payment gateway URL was not returned."
        );
      }

      // Only allow the expected SSLCommerz gateway domains.

      let paymentUrl;

      try {
        paymentUrl = new URL(result.paymentUrl);
      } catch {
        throw new Error("The payment gateway URL is invalid.");
      }

      const allowedGatewayHosts = [
        "sandbox.sslcommerz.com",
        "securepay.sslcommerz.com",
      ];

      if (
        paymentUrl.protocol !== "https:" ||
        !allowedGatewayHosts.includes(paymentUrl.hostname)
      ) {
        throw new Error(
          "The payment gateway returned an untrusted URL."
        );
      }

      // IMPORTANT:
      // Do not clear the cart here.
      // PaymentResult will clear it after verified payment.

      window.location.assign(paymentUrl.toString());
    } catch (error) {
      console.error("CHECKOUT ERROR:", error);

      setOrderError(
        error.message ||
          "Something went wrong. Please try again."
      );
    } finally {
      setIsPlacingOrder(false);
    }
  };

  // =====================================================
  // EMPTY CART
  // =====================================================

  if (cart.length === 0 && !orderPlaced) {
    return (
      <main className="checkout-page">
        <div className="checkout-empty">
          <span className="checkout-empty-icon">🛒</span>

          <h1>Your cart is empty</h1>

          <p>
            Add some cheesy favorites before checking out.
          </p>

          <Link to="/menu" className="checkout-primary-link">
            Explore Our Menu
          </Link>
        </div>
      </main>
    );
  }

  // =====================================================
  // COD ORDER SUCCESS PAGE
  // =====================================================

  if (orderPlaced) {
    return (
      <main className="checkout-page">
        <div className="checkout-success">
          <span className="checkout-success-icon">✓</span>

          <h1>Thank You for Your Order!</h1>

          <p>
            Your order has been successfully placed and saved.
            Thank you for choosing 4Cheez!
          </p>

          <Link to="/orders" className="checkout-primary-link">
            View My Orders
          </Link>

          <Link to="/menu" className="checkout-primary-link">
            Order More Food
          </Link>
        </div>
      </main>
    );
  }

  // =====================================================
  // MAIN CHECKOUT PAGE
  // =====================================================

  return (
    <main className="checkout-page">
      <div className="checkout-container">

        {/* Breadcrumb */}

        <div className="checkout-breadcrumb">
          <Link to="/">Home</Link>
          <span>/</span>
          <Link to="/cart">Cart</Link>
          <span>/</span>
          <span>Checkout</span>
        </div>

        {/* Heading */}

        <header className="checkout-heading">
          <h1>Checkout Details</h1>

          <p>
            Just a few details before we start the melty goodness.
          </p>
        </header>

        <form
          className="checkout-layout"
          onSubmit={handlePlaceOrder}
        >

          {/* Order error */}

          {orderError && (
            <p className="payment-demo-notice" role="alert">
              {orderError}
            </p>
          )}

          {paymentCheckOrderId && (
            <div className="payment-demo-notice" role="alert">
              <strong>Payment status needs checking.</strong>
              <p>
                Do not submit another payment yet. Check your order
                status first.
              </p>
              <Link to="/orders">
                Open My Orders
              </Link>
            </div>
          )}

          <div className="checkout-main">

            {/* =========================================
                FULFILLMENT
            ========================================= */}

            <section className="checkout-panel">
              <h2>Fulfillment Mode</h2>

              <div className="fulfillment-options">

                <button
                  type="button"
                  className={`fulfillment-option ${
                    fulfillment === "delivery" ? "selected" : ""
                  }`}
                  onClick={() => {
                    setFulfillment("delivery");
                    setOrderError("");
                  }}
                >
                  <span className="option-radio" />

                  <span className="option-text">
                    <strong>Home Delivery</strong>
                    <small>৳30 delivery fee</small>
                  </span>
                </button>

                <button
                  type="button"
                  className={`fulfillment-option ${
                    fulfillment === "pickup" ? "selected" : ""
                  }`}
                  onClick={() => {
                    setFulfillment("pickup");
                    setOrderError("");
                  }}
                >
                  <span className="option-radio" />

                  <span className="option-text">
                    <strong>Pickup at New Market</strong>
                    <small>No delivery fee</small>
                  </span>
                </button>

              </div>
            </section>

            {/* =========================================
                DELIVERY ADDRESS
            ========================================= */}

            {fulfillment === "delivery" && (
              <section className="checkout-panel">

                <div className="panel-heading-row">
                  <h2>Delivery Address</h2>
                  <span className="address-type">Home</span>
                </div>

                <div className="checkout-field">
                  <label htmlFor="checkout-area">
                    AREA / NEIGHBORHOOD
                  </label>

                  {editingArea ? (
                    <div className="area-edit-row">
                      <input
                        id="checkout-area"
                        value={address.area}
                        onChange={(event) =>
                          updateAddress("area", event.target.value)
                        }
                        required
                      />

                      <button
                        type="button"
                        onClick={() => setEditingArea(false)}
                      >
                        Done
                      </button>
                    </div>
                  ) : (
                    <div className="area-display">
                      <strong>{address.area}</strong>

                      <button
                        type="button"
                        onClick={() => setEditingArea(true)}
                      >
                        Change
                      </button>
                    </div>
                  )}
                </div>

                <div className="checkout-field">
                  <label htmlFor="checkout-street">
                    HOUSE, FLAT &amp; STREET DETAILS
                  </label>

                  <input
                    id="checkout-street"
                    value={address.street}
                    onChange={(event) =>
                      updateAddress("street", event.target.value)
                    }
                    required
                  />
                </div>

                <div className="checkout-form-row">

                  <div className="checkout-field">
                    <label htmlFor="checkout-contact">
                      CONTACT PERSON
                    </label>

                    <input
                      id="checkout-contact"
                      value={address.contact}
                      onChange={(event) =>
                        updateAddress("contact", event.target.value)
                      }
                      required
                    />
                  </div>

                  <div className="checkout-field">
                    <label htmlFor="checkout-phone">
                      MOBILE NUMBER
                    </label>

                    <input
                      id="checkout-phone"
                      type="tel"
                      value={address.phone}
                      onChange={(event) =>
                        updateAddress("phone", event.target.value)
                      }
                      required
                    />
                  </div>

                </div>
              </section>
            )}

            {/* =========================================
                PICKUP DETAILS
            ========================================= */}

            {fulfillment === "pickup" && (
              <section className="checkout-panel pickup-details">
                <h2>Pickup Location</h2>

                <strong>4Cheez — New Market</strong>

                <p>Khulna New Market, Block B</p>

                <p>
                  Your order will be ready for collection at the
                  restaurant.
                </p>
              </section>
            )}

            {/* =========================================
                DELIVERY ESTIMATE
            ========================================= */}

            <section className="delivery-estimate">
              <span className="estimate-clock" aria-hidden="true">
                ◷
              </span>

              <div>
                <strong>
                  {fulfillment === "delivery"
                    ? "Estimated delivery: 25–30 mins"
                    : "Estimated pickup: 15–20 mins"}
                </strong>

                <p>
                  {fulfillment === "delivery"
                    ? "From our New Market kitchen. Times may vary with traffic."
                    : "We'll prepare your order fresh for collection."}
                </p>
              </div>
            </section>

            {/* =========================================
                PAYMENT OPTIONS
            ========================================= */}

            <section className="checkout-panel">
              <h2>Payment Options</h2>

              <div className="payment-options">

                {/* CASH */}

                <label
                  className={`payment-option ${
                    payment === "cash" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="cash"
                    checked={payment === "cash"}
                    onChange={() => {
                      setPayment("cash");
                      setOrderError("");
                    }}
                  />

                  <span className="payment-option-text">
                    <strong>Cash on Delivery</strong>

                    <small>
                      Pay {formatPrice(grandTotal)} when your food arrives
                    </small>
                  </span>

                  {payment === "cash" && (
                    <span className="payment-selected-label">
                      SELECTED
                    </span>
                  )}
                </label>

                {/* BKASH */}

                <label
                  className={`payment-option ${
                    payment === "bkash" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="bkash"
                    checked={payment === "bkash"}
                    onChange={() => {
                      setPayment("bkash");
                      setOrderError("");
                    }}
                  />

                  <span className="payment-option-text">
                    <strong>bKash Mobile Wallet</strong>
                    <small>
                      Continue through the SSLCommerz secure gateway
                    </small>
                  </span>
                </label>

                {/* NAGAD */}

                <label
                  className={`payment-option ${
                    payment === "nagad" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="nagad"
                    checked={payment === "nagad"}
                    onChange={() => {
                      setPayment("nagad");
                      setOrderError("");
                    }}
                  />

                  <span className="payment-option-text">
                    <strong>Nagad Wallet</strong>
                    <small>
                      Continue through the SSLCommerz secure gateway
                    </small>
                  </span>
                </label>

                {/* CARD */}

                <label
                  className={`payment-option ${
                    payment === "card" ? "selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    value="card"
                    checked={payment === "card"}
                    onChange={() => {
                      setPayment("card");
                      setOrderError("");
                    }}
                  />

                  <span className="payment-option-text">
                    <strong>Credit / Debit Card</strong>
                    <small>
                      Visa, Mastercard and supported cards
                    </small>
                  </span>
                </label>

              </div>

              {payment !== "cash" && (
                <p className="payment-demo-notice">
                  <strong>Secure online payment:</strong> You will
                  be redirected to SSLCommerz to complete your
                  payment. You may need to select your payment
                  method again on the gateway page.
                </p>
              )}
            </section>

            {/* =========================================
                ORDER NOTES
            ========================================= */}

            <section className="checkout-panel">
              <h2>Order Notes</h2>

              <div className="checkout-field">
                <label htmlFor="checkout-notes">
                  SPECIAL INSTRUCTIONS (OPTIONAL)
                </label>

                <textarea
                  id="checkout-notes"
                  rows="4"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Any special instructions for your order?"
                />
              </div>

              <p className="notes-hint">
                Food customizations are listed with each item in your
                order.
              </p>
            </section>

          </div>

          {/* =========================================
              ORDER SUMMARY
          ========================================= */}

          <aside className="checkout-sidebar">

            <section className="checkout-panel order-summary">
              <h2>Order Summary</h2>

              <div className="summary-items">

                {cart.map((item) => (
                  <div className="summary-item" key={item.id}>

                    <div className="summary-item-image">
                      <img
                        src={
                          item.name === "Golden Cheezy Wedges"
                            ? goldenWedges
                            : item.name === "Garden Fresh Salad"
                              ? gardenSalad
                              : item.image
                        }
                        alt={item.name}
                      />
                    </div>

                    <div className="summary-item-info">
                      <strong>
                        {item.quantity} × {item.name}
                      </strong>

                      <small>
                        {item.name === "Loaded Ultimate Cheez Box"
                          ? "Extra Melty Cheese Blast (+৳50)"
                          : "Standard patty • No onions"}
                      </small>
                    </div>

                    <strong className="summary-item-price">
                      {formatPrice(item.price * item.quantity)}
                    </strong>

                  </div>
                ))}

              </div>

              <div className="summary-line">
                <span>
                  Subtotal (
                  {cart.reduce(
                    (sum, item) => sum + item.quantity,
                    0
                  )} items)
                </span>

                <span>{formatPrice(subtotal)}</span>
              </div>

              {discount > 0 && (
                <div className="summary-line discount-line">
                  <span>
                    Promo Discount ({appliedCoupon?.code})
                  </span>

                  <span>−{formatPrice(discount)}</span>
                </div>
              )}

              <div className="summary-line">
                <span>
                  Delivery Fee
                  {fulfillment === "delivery"
                    ? " (New Market area)"
                    : ""}
                </span>

                <span>{formatPrice(deliveryFee)}</span>
              </div>

              <div className="summary-line">
                <span>Govt VAT / Tax</span>
                <span>{formatPrice(tax)}</span>
              </div>

              <div className="summary-grand-total">
                <div>
                  <strong>Grand Total</strong>
                  <small>Inclusive of all taxes</small>
                </div>

                <strong>{formatPrice(grandTotal)}</strong>
              </div>

              {discount > 0 && (
                <div className="savings-message">
                  You're saving {formatPrice(discount)} on your cheese haul!
                </div>
              )}

              {/* SUBMIT BUTTON */}

              <button
                className="place-order-btn"
                type="submit"
                disabled={
                  cart.length === 0 ||
                  isPlacingOrder ||
                  isValidatingPromo ||
                  Boolean(paymentCheckOrderId)
                }
              >
                {paymentCheckOrderId
                  ? "Check Your Order Status"
                  : isPlacingOrder
                    ? payment === "cash"
                      ? "Placing Your Order..."
                      : "Connecting to Secure Payment..."
                    : payment === "cash"
                      ? `Place Order (${formatPrice(grandTotal)})`
                      : `Continue to Secure Payment (${formatPrice(grandTotal)})`}
              </button>

              <p className="order-terms">
                {payment === "cash"
                  ? `Pay ${formatPrice(grandTotal)} in cash when your food arrives.`
                  : "You will be redirected to SSLCommerz to complete your online payment."}

                <br />

                By placing an order, you agree to our Terms of Service.
              </p>

            </section>

            {/* =====================================
                PROMO CODE
            ===================================== */}

            <section className="checkout-panel promo-panel">

              <div className="promo-heading">
                <h3>Promo Code</h3>

                <button
                  type="button"
                  onClick={() => {
                    setPromoMessage(
                      "Enter a coupon code from our current offers."
                    );
                  }}
                >
                  View offers
                </button>
              </div>

              <div className="promo-input-row">

                <input
                  type="text"
                  value={promoInput}
                  onChange={(event) => {
                    setPromoInput(event.target.value);
                    setPromoMessage("");
                  }}
                  placeholder="Enter promo code"
                  aria-label="Promo code"
                  disabled={
                    Boolean(appliedCoupon) || isValidatingPromo
                  }
                />

                {appliedCoupon ? (
                  <button
                    type="button"
                    className="promo-applied-btn"
                    onClick={removePromo}
                  >
                    APPLIED
                  </button>
                ) : (
                  <button
                    type="button"
                    className="promo-apply-btn"
                    onClick={applyPromo}
                    disabled={isValidatingPromo}
                  >
                    {isValidatingPromo
                      ? "CHECKING..."
                      : "APPLY"}
                  </button>
                )}

              </div>

              {promoMessage && (
                <p
                  className={`promo-message ${
                    appliedCoupon ? "promo-success" : ""
                  }`}
                  role="status"
                >
                  {promoMessage}
                </p>
              )}

              {appliedCoupon && (
                <button
                  type="button"
                  className="promo-remove-btn"
                  onClick={removePromo}
                >
                  Remove
                </button>
              )}

              {!appliedCoupon && !promoMessage && (
                <p className="promo-hint">
                  Enter a coupon code from our current offers.
                </p>
              )}

            </section>

            <Link to="/cart" className="back-to-cart">
              ← Back to cart to edit items
            </Link>

          </aside>
        </form>
      </div>

      {/* FOOTER */}

      <footer className="checkout-footer">

        <div className="footer-content">

          <div className="footer-brand">
            <Link to="/" className="footer-logo">
              <span>4</span>
              <strong>cheez</strong>
            </Link>

            <p>
              Indulge in the cheesiest boxes, gourmet pizzas, and
              oven-baked pastas right in the heart of Khulna. Melty
              goodness delivered straight to your door.
            </p>
          </div>

          <div className="footer-column">
            <h3>OUR MENU</h3>
            <Link to="/menu">Cheez Boxes</Link>
            <Link to="/menu">Gourmet Pizzas</Link>
            <Link to="/menu">Oven-Baked Pastas</Link>
            <Link to="/menu">Steak Burgers</Link>
          </div>

          <div className="footer-column">
            <h3>HELP &amp; SUPPORT</h3>
            <Link to="/orders">Track Order</Link>
            <Link to="/menu">AI Assistant Guide</Link>
            <Link to="/account">Terms of Service</Link>
            <Link to="/account">Privacy Policy</Link>
          </div>

          <div className="footer-column">
            <h3>CONTACT US</h3>
            <span>Khulna New Market, Block B</span>
            <span>Phone: +880 1712-444333</span>
            <span>Email: hello@4cheez.com</span>
          </div>

        </div>

        <div className="footer-bottom">
          <p>
            © 2026 4Cheez Restaurant, Khulna. All rights reserved.
          </p>

          <div className="footer-socials" aria-label="Social media">
            <span>f</span>
            <span>◎</span>
            <span>▣</span>
          </div>
        </div>

      </footer>
    </main>
  );
}

export default Checkout;
