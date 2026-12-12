
import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import "./SignIn.css";

import foodImage from "../../assets/Cheesy Meatball Skewer Box.png";

function SignIn() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (event) => {
    event.preventDefault();

    if (!email.trim() || !password) {
      alert("Please enter both email and password.");
      return;
    }

    if (loading) return;

    setLoading(true);

    try {
      const response = await fetch(
        "http://localhost:5000/api/auth/login",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        alert(data.message || "Login failed. Please try again.");
        return;
      }

      if (!data.token || !data.user) {
        alert("The server returned an invalid login response.");
        return;
      }

      // Only customer accounts can use this login page.
      if (
        String(data.user.role || "").toLowerCase() !== "customer"
      ) {
        alert(
          "This is an admin account. Please use the Admin Login page."
        );
        return;
      }

      // Remove only the previous customer session.
      // Keep the admin session untouched.
      localStorage.removeItem("token");
      localStorage.removeItem("user");

      sessionStorage.removeItem("token");
      sessionStorage.removeItem("user");

      // Save the customer session.
      const storage = rememberMe
        ? localStorage
        : sessionStorage;

      storage.setItem("token", data.token);
      storage.setItem("user", JSON.stringify(data.user));

      alert("Login successful!");

      // Navigate to the customer home page.
      navigate("/", { replace: true });

    } catch (error) {
      console.error("LOGIN CONNECTION ERROR:", error);

      alert(
        "Cannot connect to the server. Check your backend and MongoDB connection."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="signin-page">
      <main className="signin-container">

        {/* LEFT SIDE */}
        <div className="signin-left">
          <div className="signin-logo">
            <span>4</span>
            <strong>cheez</strong>
          </div>

          <h1>The cheese never stops.</h1>

          <p>
            Join our premium cheesiness club. Save your
            default locations, customize your boxes with
            one tap, and get exclusive access to new loaded
            recipe releases.
          </p>

          <img
            src={foodImage}
            alt="Cheesy Meatball Skewer Box"
            className="signin-food-image"
          />
        </div>

        {/* RIGHT SIDE */}
        <div className="signin-right">
          <h2>Welcome to 4Cheez</h2>

          <p className="signin-subtitle">
            Enter your credentials to access your cheese stash.
          </p>

          <form onSubmit={handleLogin}>

            {/* EMAIL */}
            <label htmlFor="email">Email</label>

            <input
              id="email"
              name="email"
              type="email"
              placeholder="hello@example.com"
              value={email}
              autoComplete="email"
              required
              onChange={(event) =>
                setEmail(event.target.value)
              }
            />

            {/* PASSWORD */}
            <div className="password-heading">
              <label htmlFor="password">Password</label>

              <a
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  alert("Password reset is not set up yet.");
                }}
              >
                Forgot Password?
              </a>
            </div>

            <div className="password-container">
              <input
                id="password"
                name="password"
                type="password"
                placeholder="Enter your password"
                value={password}
                autoComplete="current-password"
                required
                onChange={(event) =>
                  setPassword(event.target.value)
                }
              />
            </div>

            {/* REMEMBER ME */}
            <label className="remember-me">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) =>
                  setRememberMe(event.target.checked)
                }
              />

              <span>
                Keep me signed in to this computer
              </span>
            </label>

            {/* SIGN IN */}
            <button
              type="submit"
              className="signin-button"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          {/* GOOGLE */}
          <button
            type="button"
            className="google-button"
            onClick={() =>
              alert("Google sign-in is not set up yet.")
            }
          >
            <span>ⓖ</span>
            Continue with Google
          </button>

          {/* SIGN UP */}
          <p className="create-account">
            New to 4Cheez?{" "}
            <Link to="/signup">Create an account</Link>
          </p>
        </div>
      </main>

      {/* FOOTER */}
      <footer className="signin-footer">
        <div className="footer-content">

          <div className="footer-about">
            <div className="footer-logo">
              <span>4</span>
              <strong>cheez</strong>
            </div>

            <p>
              Indulge in the cheesiest boxes, gourmet pizzas,
              and oven-baked pastas right in the heart of
              Khulna. Melty goodness delivered straight to your
              door.
            </p>
          </div>

          <div className="footer-column">
            <h4>OUR MENU</h4>
            <a href="#">Cheez Boxes</a>
            <a href="#">Gourmet Pizzas</a>
            <a href="#">Oven-Baked Pastas</a>
            <a href="#">Steak Burgers</a>
          </div>

          <div className="footer-column">
            <h4>HELP & SUPPORT</h4>
            <a href="#">Track Order</a>
            <a href="#">AI Assistant Guide</a>
            <a href="#">Terms of Service</a>
            <a href="#">Privacy Policy</a>
          </div>

          <div className="footer-column">
            <h4>CONTACT US</h4>
            <a href="#">Khulna New Market, Block B</a>
            <a href="#">Phone: +880 1712-444333</a>
            <a href="#">Email: hello@4cheez.com</a>
          </div>

        </div>

        <div className="footer-bottom">
          <p>
            © 2026 4Cheez Restaurant, Khulna.
            All rights reserved.
          </p>

          <div className="social-icons">
            <span>f</span>
            <span>◎</span>
            <span>▶</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default SignIn;
