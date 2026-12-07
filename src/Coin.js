/**
 * Coin.js - Community Coin with Intercoin Backing
 *
 * Implements the exchange rate model from the Intercloud paper:
 * - rate(c) = reserves / supply
 * - effectiveRate(c, discount) = rate(c) * (1 - discount * sensitivity)
 */

class Coin {
  /**
   * Create a community coin
   * @param {Object} options
   * @param {string} options.id - Unique coin identifier
   * @param {string} options.name - Human-readable name
   * @param {number} options.reserves - Intercoin backing (in smallest units)
   * @param {number} options.supply - Circulating supply
   * @param {number} options.sensitivity - Discount sensitivity [0, 1]
   */
  constructor(options = {}) {
    this.id = options.id || this._generateId();
    this.name = options.name || 'Community Coin';
    this.reserves = options.reserves || 0;
    this.supply = options.supply || 0;
    this.sensitivity = options.sensitivity || 0;

    // Validate sensitivity
    if (this.sensitivity < 0 || this.sensitivity > 1) {
      throw new Error('Sensitivity must be between 0 and 1');
    }
  }

  _generateId() {
    return 'coin_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
  }

  /**
   * Get the base exchange rate (reserves / supply)
   * @returns {number} Exchange rate, or 0 if supply is 0
   */
  rate() {
    if (this.supply === 0) return 0;
    return this.reserves / this.supply;
  }

  /**
   * Get the effective rate with discount applied
   * @param {number} discount - Discount factor [0, 1]
   * @returns {number} Effective exchange rate
   */
  effectiveRate(discount = 0) {
    if (discount < 0 || discount > 1) {
      throw new Error('Discount must be between 0 and 1');
    }
    return this.rate() * (1 - discount * this.sensitivity);
  }

  /**
   * Calculate Intercoin value for a given coin amount
   * @param {number} amount - Amount of this coin
   * @param {number} discount - Optional discount
   * @returns {number} Intercoin value
   */
  toIntercoin(amount, discount = 0) {
    return amount * this.effectiveRate(discount);
  }

  /**
   * Calculate coin amount from Intercoin value
   * @param {number} intercoin - Intercoin amount
   * @param {number} discount - Optional discount
   * @returns {number} Coin amount
   */
  fromIntercoin(intercoin, discount = 0) {
    const rate = this.effectiveRate(discount);
    if (rate === 0) return 0;
    return intercoin / rate;
  }

  /**
   * Mint new coins (increases supply and reserves proportionally)
   * @param {number} amount - Coins to mint
   * @param {number} intercoinBacking - Intercoin to add as backing
   */
  mint(amount, intercoinBacking) {
    if (amount < 0 || intercoinBacking < 0) {
      throw new Error('Amount and backing must be non-negative');
    }
    this.supply += amount;
    this.reserves += intercoinBacking;
  }

  /**
   * Burn coins (decreases supply and releases proportional reserves)
   * @param {number} amount - Coins to burn
   * @returns {number} Intercoin released
   */
  burn(amount) {
    if (amount < 0) {
      throw new Error('Amount must be non-negative');
    }
    if (amount > this.supply) {
      throw new Error('Cannot burn more than supply');
    }

    const intercoinReleased = this.toIntercoin(amount);
    this.supply -= amount;
    this.reserves -= intercoinReleased;
    return intercoinReleased;
  }

  /**
   * Serialize to plain object
   */
  toObject() {
    return {
      id: this.id,
      name: this.name,
      reserves: this.reserves,
      supply: this.supply,
      sensitivity: this.sensitivity
    };
  }

  /**
   * Deserialize from plain object
   */
  static fromObject(obj) {
    return new Coin(obj);
  }
}

/**
 * CoinRegistry - Manages multiple coins
 */
class CoinRegistry {
  constructor() {
    this.coins = new Map();
  }

  /**
   * Register a coin
   */
  register(coin) {
    if (this.coins.has(coin.id)) {
      throw new Error(`Coin ${coin.id} already registered`);
    }
    this.coins.set(coin.id, coin);
    return coin;
  }

  /**
   * Get a coin by ID
   */
  get(coinId) {
    return this.coins.get(coinId);
  }

  /**
   * List all coins
   */
  list() {
    return Array.from(this.coins.values());
  }

  /**
   * Calculate total Intercoin value of a portfolio
   * @param {Object} amounts - Map of coinId -> amount
   * @param {number} discount - Optional discount
   * @returns {number} Total Intercoin value (dot product)
   */
  dotProduct(amounts, discount = 0) {
    let total = 0;
    for (const [coinId, amount] of Object.entries(amounts)) {
      const coin = this.coins.get(coinId);
      if (!coin) {
        throw new Error(`Unknown coin: ${coinId}`);
      }
      total += coin.toIntercoin(amount, discount);
    }
    return total;
  }

  /**
   * Serialize
   */
  toObject() {
    const coins = {};
    for (const [id, coin] of this.coins) {
      coins[id] = coin.toObject();
    }
    return { coins };
  }

  /**
   * Deserialize
   */
  static fromObject(obj) {
    const registry = new CoinRegistry();
    for (const [id, coinData] of Object.entries(obj.coins || {})) {
      registry.coins.set(id, Coin.fromObject(coinData));
    }
    return registry;
  }
}

export { Coin, CoinRegistry };
