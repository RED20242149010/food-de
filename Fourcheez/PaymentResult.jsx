import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { Link, useSearchParams } from "react-router-dom";
import { useCart } from "../../context/CartTemp";
import "./PaymentResult.css";

const API_URL = "http://localhost:5000";

function PaymentResult() {
  const [searchParams] = useSearchParams();
  const { clearCart } = useCart();

  const paymentStatus = (
    searchParams.get("status") || ""
  ).toLowerCase();

  const orderId = searchParams.get("orderId");

  const [verificationStatus, setVerificationStatus] =
    useState("checking");

  const [order, setOrder] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");

  // Prevent duplicate verification requests.
  const verificationInProgress = useRef(false);

  // Prevent clearing the cart more than once.
  const cartCleared = useRef(false);

  // =====================================================
  // VERIFY PAYMENT WITH BACKEND
  // =====================================================

  const verifyPayment = useCallback(async () => {
    if (verificationInProgress.current) {
      return;
    }

    if (!orderId) {
      setVerificationStatus("error");
      setErrorMessage(
        "We could not find your order reference. Please check your order history or contact support."
      );
      return;
    }

    const token =
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");

    if (!token) {
      setVerificationStatus("error");
      setErrorMessage(
        "Your customer login session is missing. Please sign in to check your order."
      );
      return;
    }

    verificationInProgress.current = true;

    setVerificationStatus("checking");
    setErrorMessage("");

    try {
      const response = await fetch(
        `${API_URL}/api/orders/${encodeURIComponent(orderId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.message || "Unable to verify your order."
        );
      }

      if (!result.order) {
        throw new Error(
          "Order information was not returned."
        );
      }

      setOrder(result.order);

      // Trust only the payment status stored by the backend.
      if (
        result.order.paymentMethod === "sslcommerz" &&
        result.order.paymentStatus === "paid"
      ) {
        // Clear the cart only once.
        if (!cartCleared.current) {
          cartCleared.current = true;
          clearCart();
        }

        setVerificationStatus("paid");
        return;
      }

      if (result.order.paymentStatus === "failed") {
        setVerificationStatus("failed");
        return;
      }

      if (result.order.paymentStatus === "pending") {
        setVerificationStatus("pending");
        return;
      }

      setVerificationStatus("error");

      setErrorMessage(
        "We could not confirm this payment. Please contact support."
      );
    } catch (error) {
      console.error(
        "PAYMENT VERIFICATION ERROR:",
        error
      );

      setVerificationStatus("error");

      setErrorMessage(
        error.message ||
          "Unable to verify your payment. Please try again."
      );
    } finally {
      verificationInProgress.current = false;
    }
  }, [orderId, clearCart]);

  // =====================================================
  // INITIAL PAYMENT RESULT
  // =====================================================

  useEffect(() => {
    if (
      paymentStatus === "cancelled" ||
      paymentStatus === "canceled"
    ) {
      setVerificationStatus("cancelled");
      return;
    }

    if (
      paymentStatus === "failed" ||
      paymentStatus === "verification_failed"
    ) {
      setVerificationStatus("failed");
      return;
    }

    if (paymentStatus === "success") {
      verifyPayment();
      return;
    }

    setVerificationStatus("error");

    setErrorMessage(
      "The payment result is not recognized. Please check your order history."
    );
  }, [paymentStatus, verifyPayment]);

  // =====================================================
  // FORMAT PRICE
  // =====================================================

  const formatPrice = (price) => {
    return `৳${Number(price || 0).toLocaleString("en-BD")}`;
  };

  // =====================================================
  // PAGE CONTENT
  // =====================================================

  return (
    <main className="payment-result-page">
      <div className="payment-result-container">

        {/* CHECKING */}

        {verificationStatus === "checking" && (
          <section className="payment-result-card">
            <div className="payment-result-loader">
              <span />
            </div>

            <h1>Verifying Your Payment</h1>

            <p>
              Please wait while we securely verify your
              transaction with FourCheez.
            </p>

            <small>
              Do not close this page while verification is in
              progress.
            </small>
          </section>
        )}

        {/* SUCCESS */}

        {verificationStatus === "paid" && (
          <section className="payment-result-card payment-success">

            <div className="payment-result-icon success-icon">
              ✓
            </div>

            <span className="payment-result-label">
              PAYMENT CONFIRMED
            </span>

            <h1>Payment Successful!</h1>

            <p>
              Your payment has been verified successfully.
              Your FourCheez order is confirmed.
            </p>

            {order && (
              <div className="payment-order-details">
                <div>
                  <span>Order ID</span>
                  <strong>{order._id}</strong>
                </div>

                <div>
                  <span>Payment Method</span>
                  <strong>SSLCommerz</strong>
                </div>

                <div>
                  <span>Payment Status</span>
                  <strong className="paid-text">Paid</strong>
                </div>

                <div>
                  <span>Total Paid</span>
                  <strong>{formatPrice(order.total)}</strong>
                </div>
              </div>
            )}

            <div className="payment-result-actions">
              <Link
                to="/orders"
                className="payment-result-primary"
              >
                View My Orders
              </Link>

              <Link
                to="/menu"
                className="payment-result-secondary"
              >
                Order More Food
              </Link>
            </div>
          </section>
        )}

        {/* PENDING */}

        {verificationStatus === "pending" && (
          <section className="payment-result-card">

            <div className="payment-result-icon pending-icon">
              !
            </div>

            <span className="payment-result-label">
              PAYMENT PROCESSING
            </span>

            <h1>Payment Is Being Verified</h1>

            <p>
              Your order exists, but our server has not yet
              confirmed the payment. Please wait a little and
              check again.
            </p>

            {order && (
              <div className="payment-order-details">
                <div>
                  <span>Order ID</span>
                  <strong>{order._id}</strong>
                </div>

                <div>
                  <span>Order Total</span>
                  <strong>{formatPrice(order.total)}</strong>
                </div>

                <div>
                  <span>Payment Status</span>
                  <strong className="pending-text">
                    Pending
                  </strong>
                </div>
              </div>
            )}

            <button
              type="button"
              className="payment-result-primary"
              onClick={verifyPayment}
            >
              Check Payment Again
            </button>

            <p className="payment-result-help">
              If money was deducted, do not pay again immediately.
              Contact FourCheez support with your order ID.
            </p>

            <Link
              to="/orders"
              className="payment-result-text-link"
            >
              View My Orders
            </Link>
          </section>
        )}

        {/* FAILED */}

        {verificationStatus === "failed" && (
          <section className="payment-result-card">

            <div className="payment-result-icon failed-icon">
              ×
            </div>

            <span className="payment-result-label">
              PAYMENT NOT COMPLETED
            </span>

            <h1>Payment Failed</h1>

            <p>
              We could not confirm a successful payment for
              your transaction.
            </p>

            {order && (
              <div className="payment-order-details">
                <div>
                  <span>Order ID</span>
                  <strong>{order._id}</strong>
                </div>

                <div>
                  <span>Payment Status</span>
                  <strong className="failed-text">
                    Failed
                  </strong>
                </div>
              </div>
            )}

            <div className="payment-result-actions">
              <Link
                to="/orders"
                className="payment-result-primary"
              >
                View My Orders
              </Link>

              <Link
                to="/cart"
                className="payment-result-secondary"
              >
                Return to Cart
              </Link>
            </div>
          </section>
        )}

        {/* CANCELLED */}

        {verificationStatus === "cancelled" && (
          <section className="payment-result-card">

            <div className="payment-result-icon failed-icon">
              ×
            </div>

            <span className="payment-result-label">
              PAYMENT CANCELLED
            </span>

            <h1>Payment Was Cancelled</h1>

            <p>
              You cancelled the payment process or returned
              from the payment gateway without completing it.
              Your cart has not been cleared.
            </p>

            <div className="payment-result-actions">
              <Link
                to="/checkout"
                className="payment-result-primary"
              >
                Return to Checkout
              </Link>

              <Link
                to="/cart"
                className="payment-result-secondary"
              >
                View Cart
              </Link>
            </div>
          </section>
        )}

        {/* ERROR */}

        {verificationStatus === "error" && (
          <section className="payment-result-card">

            <div className="payment-result-icon failed-icon">
              !
            </div>

            <h1>Unable to Verify Payment</h1>

            <p>
              {errorMessage ||
                "Something went wrong while checking your payment."}
            </p>

            {orderId && (
              <div className="payment-order-details">
                <div>
                  <span>Order Reference</span>
                  <strong>{orderId}</strong>
                </div>
              </div>
            )}

            <div className="payment-result-actions">
              <button
                type="button"
                className="payment-result-primary"
                onClick={verifyPayment}
              >
                Try Verification Again
              </button>

              <Link
                to="/orders"
                className="payment-result-secondary"
              >
                View My Orders
              </Link>
            </div>
          </section>
        )}

        {/* FOOTER */}

        <Link to="/" className="payment-result-brand">
          <span>4</span>
          <strong>cheez</strong>
        </Link>

      </div>
    </main>
  );
}

export default PaymentResult;