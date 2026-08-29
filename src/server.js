const express = require("express");

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "widgetplatform-api"
  });
});

app.listen(port, () => {
  console.log(`API is running on http://localhost:${port}`);
});
