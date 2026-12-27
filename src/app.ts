import express from "express";
import cors from "cors";
import router from "./routes/index.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";

const app = express();

// middleware
app.use(express.json());
app.use(
  cors({
    origin: (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, ""),
    credentials: true,
  })
);

app.get("/", (_req, res) => {
  res.send("CaterPro server is running");
});

app.use("/api", router);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
