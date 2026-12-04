const { addUp } = require("./math.cjs");

module.exports = { report: () => `sum ${addUp(2, 3)}` };
