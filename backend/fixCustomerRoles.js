
const mongoose = require("mongoose");
require("dotenv").config();

const User = require("./models/User");

async function fixCustomerRoles() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    const result = await User.updateMany(
      { role: { $exists: false } },
      { $set: { role: "customer" } }
    );

    console.log("Customer roles updated successfully!");
    console.log("Documents matched:", result.matchedCount);
    console.log("Documents updated:", result.modifiedCount);
  } catch (error) {
    console.error("ERROR:", error.message);
  } finally {
    await mongoose.disconnect();
  }
}

fixCustomerRoles();
