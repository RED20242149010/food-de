
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./OrderHistory.css";

function OrderHistory() {
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cancellingOrderId, setCancellingOrderId] = useState(null);
  const [cancelError, setCancelError] = useState("");

  // ======================================================
  // FETCH CUSTOMER ORDERS
  // ======================================================

  useEffect(() => {
    const fetchOrders = async () => {
      const token =
        localStorage.getItem("token") ||
        sessionStorage.getItem("token");

      if (!token) {
        navigate("/signin", { replace: true });
        return;
      }

      try {
        const response = await fetch(
          "http://localhost:5000/api/orders",
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.message || "Could not load orders."
          );
        }

        setOrders(
          Array.isArray(data) ? data : data.orders || []
        );
      } catch (err) {
        console.error("ORDER HISTORY ERROR:", err);
        setError(err.message || "Something went wrong.");
      } finally {
        setLoading(false);
      }
    };

    fetchOrders();
  }, [navigate]);

  // ======================================================
  // CANCEL ORDER
  // ======================================================

  const handleCancelOrder = async (orderId) => {
    const confirmed = window.confirm(
      "Are you sure you want to cancel this order?"
    );

    if (!confirmed) {
      return;
    }

    const token =
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");

    if (!token) {
      navigate("/signin", { replace: true });
      return;
    }

    try {
      setCancellingOrderId(orderId);
      setCancelError("");

      const response = await fetch(
        `http://localhost:5000/api/orders/${orderId}/cancel`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to cancel order."
        );
      }

      // Update the order immediately on the page

      setOrders((previousOrders) =>
        previousOrders.map((order) =>
          order._id === orderId
            ? {
                ...order,
                status: data.order?.status || "cancelled",
              }
            : order
        )
      );

      alert("Your order has been cancelled successfully!");
    } catch (err) {
      console.error("CANCEL ORDER ERROR:", err);

      setCancelError(
        err.message || "Unable to cancel order."
      );
    } finally {
      setCancellingOrderId(null);
    }
  };

  // ======================================================
  // FORMAT HELPERS
  // ======================================================

  const formatPrice = (amount) =>
    `৳${Number(amount || 0).toLocaleString("en-BD")}`;

  const formatDate = (date) =>
    new Date(date).toLocaleString("en-BD", {
      dateStyle: "medium",
      timeStyle: "short",
    });

  const normalizeStatus = (status) =>
    String(status || "placed")
      .toLowerCase()
      .replaceAll("_", " ")
      .replaceAll("-", " ");

  // ======================================================
  // LOADING
  // ======================================================

  if (loading) {
    return (
      <div className="order-history-message">
        Loading your orders...
      </div>
    );
  }

  // ======================================================
  // ERROR
  // ======================================================

  if (error) {
    return (
      <div className="order-history-message">
        <h2>Unable to load orders</h2>
        <p>{error}</p>

        <button onClick={() => window.location.reload()}>
          Try Again
        </button>
      </div>
    );
  }

  // ======================================================
  // MAIN PAGE
  // ======================================================

  return (
    <div className="order-history-page">

      <div className="order-history-header">
        <div>
          <p className="order-history-eyebrow">
            YOUR 4CHEEZ ACCOUNT
          </p>

          <h1>My Orders</h1>

          <p>
            Track your orders and see what you've ordered before.
          </p>
        </div>

        <Link
          to="/menu"
          className="order-history-shop-button"
        >
          Order Again
        </Link>
      </div>

      {/* CANCELLATION ERROR */}

      {cancelError && (
        <div className="order-history-message">
          <p>{cancelError}</p>

          <button onClick={() => setCancelError("")}>
            Dismiss
          </button>
        </div>
      )}

      {/* EMPTY ORDERS */}

      {orders.length === 0 ? (
        <div className="empty-orders">
          <h2>No orders yet!</h2>

          <p>
            Your delicious 4Cheez orders will appear here.
          </p>

          <Link to="/menu">
            Explore Our Menu
          </Link>
        </div>
      ) : (

        // ==================================================
        // ORDER LIST
        // ==================================================

        <div className="order-history-list">

          {orders.map((order) => {
            const status = normalizeStatus(order.status);

            const isPlaced = status === "placed";

            const isDelivered = status === "delivered";

            const isCancelled =
              status === "cancelled" ||
              status === "canceled";

            const isCancelling =
              cancellingOrderId === order._id;

            return (
              <article
                className="order-card"
                key={order._id}
              >

                {/* ORDER HEADER */}

                <div className="order-card-header">
                  <div>
                    <span className="order-label">
                      ORDER ID
                    </span>

                    <h3>#{order._id}</h3>

                    <p>{formatDate(order.createdAt)}</p>
                  </div>

                  <span
                    className={`order-status ${status.replaceAll(
                      " ",
                      "-"
                    )}`}
                  >
                    {status}
                  </span>
                </div>

                {/* ORDER ITEMS */}

                <div className="order-items">
                  {order.items?.map((item, index) => (
                    <div
                      className="order-item"
                      key={`${item.productId || item.name}-${index}`}
                    >
                      <div className="order-item-image">
                        {item.image ? (
                          <img
                            src={item.image}
                            alt={item.name}
                          />
                        ) : (
                          <span>🧀</span>
                        )}
                      </div>

                      <div className="order-item-details">
                        <strong>{item.name}</strong>

                        <span>
                          Quantity: {item.quantity}
                        </span>
                      </div>

                      <strong>
                        {formatPrice(
                          Number(item.price || 0) *
                          Number(item.quantity || 0)
                        )}
                      </strong>
                    </div>
                  ))}
                </div>

                {/* PAYMENT DETAILS */}

                <div className="order-card-footer">
                  <div className="order-payment-details">
                    <span>Payment</span>

                    <strong>
                      {String(
                        order.paymentMethod || "Not available"
                      ).replaceAll("_", " ")}
                    </strong>

                    <span
                      className={`payment-status ${String(
                        order.paymentStatus || "pending"
                      ).toLowerCase()}`}
                    >
                      {order.paymentStatus || "pending"}
                    </span>
                  </div>

                  <div className="order-total">
                    <span>Order Total</span>

                    <strong>
                      {formatPrice(order.total)}
                    </strong>
                  </div>
                </div>

                {/* ORDER ACTIONS */}

                <div className="order-actions">

                  {!isCancelled && (
                    <Link
                      to={`/track-order/${order._id}`}
                      className="track-order-button"
                    >
                      {isDelivered
                        ? "View Order"
                        : "Track Order"}
                    </Link>
                  )}

                  {isDelivered && (
                    <Link
                      to={`/rate-order/${order._id}`}
                      className="rate-order-button"
                    >
                      ★ Rate Order
                    </Link>
                  )}

                  <Link
                    to="/menu"
                    className="reorder-button"
                  >
                    Reorder
                  </Link>

                  {/* CANCEL BUTTON: ONLY FOR PLACED ORDERS */}

                  {isPlaced && (
                    <button
                      type="button"
                      className="cancel-order-button"
                      onClick={() =>
                        handleCancelOrder(order._id)
                      }
                      disabled={isCancelling}
                    >
                      {isCancelling
                        ? "Cancelling..."
                        : "Cancel Order"}
                    </button>
                  )}

                </div>
              </article>
            );
          })}

        </div>
      )}
    </div>
  );
}

export default OrderHistory;
