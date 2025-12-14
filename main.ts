/*
 * Original source: https://github.com/bbondy/bloom-filter-js
 * License: MPLv2
 *
 * Context:
 * Bloom filters are used in Brian Bondy's ABP filter parser. They are far more
 * space efficient than regular sets, which makes a difference here as ad blocker
 * lists can be quite large (multiple MB)
 *
 * Also, we don't need a complex implementation here.
 *
 * The file was inlined because:
 * a) It's a very simple implementation and shouldn't need lots of maintenance
 * b) It's not maintained on GitHub anyways
 * c) It doesn't have TypeScript support + is surprisingly complex in its original form
 *    (e.g. converting between Uint8Array and number[]) inside of algorithms, making typing hard to follow)
 */

/**
 * A very simple Bloom filter implementation. Uses Rabin fingerprints for hashing.
 *
 * A bloom filter is a probabilistic data structure that can check whether an element does not exist in a set in O(1) time.
 * Checking whether an element exists is probabilistic.
 */
export class BloomFilter {
  buffer: Uint8Array
  bufferBitSize: number
  hashFns: HashFunction[]
  setBit: (bitLocation: number) => void
  isBitSet: (bitLocation: number) => boolean

  /**
   * Constructs a new BloomFilter instance.
   * If you'd like to initialize with a specific size just call BloomFilter.from(Array.from(Uint8Array(size).values()))
   * Note that there is purposely no remove call because adding that would introduce false negatives.
   *
   * @param bitsPerElement Used along with estimatedNumberOfElements to figure out the size of the BloomFilter
   *   By using 10 bits per element you'll have roughly 1% chance of false positives.
   * @param estimatedNumberOfElements Used along with bitsPerElementto figure out the size of the BloomFilter
   * @param hashFns An array of hash functions to use. These can be custom but they should be of the form
   *   (arrayValues, lastHash, lastCharCode) where the last 2 parameters are optional and are used to make
   *   a rolling hash to save computation.
   */
  constructor(
    bitsPerElement: number | Uint8Array | number[] = 10,
    estimatedNumberOfElements: number | HashFunction[] = 50000,
    hashFns?: HashFunction[],
  ) {
    if (ArrayBuffer.isView(bitsPerElement)) {
      // Re-order params
      this.buffer = bitsPerElement
      if (estimatedNumberOfElements.constructor === Array) {
        hashFns = estimatedNumberOfElements
      }
      // Calculate new buffer size
      this.bufferBitSize = this.buffer.length * 8
    } else if (Array.isArray(bitsPerElement)) {
      // Re-order params
      const arrayLike = bitsPerElement
      if (estimatedNumberOfElements.constructor === Array) {
        hashFns = estimatedNumberOfElements
      }
      // Calculate new buffer size
      this.bufferBitSize = arrayLike.length * 8
      this.buffer = new Uint8Array(arrayLike)
    } else {
      // Calculate the needed buffer size in bytes
      this.bufferBitSize =
        bitsPerElement * (estimatedNumberOfElements as number)
      this.buffer = new Uint8Array(Math.ceil(this.bufferBitSize / 8))
    }
    this.hashFns = hashFns || [
      simpleHashFn(11),
      simpleHashFn(17),
      simpleHashFn(23),
    ]
    this.setBit = setBit.bind(this, this.buffer)
    this.isBitSet = isBitSet.bind(this, this.buffer)
  }

  /**
   * Construct a Bloom filter from a previous array of data
   * Note that the hash functions must be the same!
   */
  static from(arrayLike: number[] | Uint8Array, hashFns?: HashFunction[]) {
    return new BloomFilter(arrayLike, hashFns)
  }

  /**
   * Given a string gets all the locations to check/set in the buffer
   * for that string.
   * @param charCodes An array of the char codes to use for the hash
   */
  private getLocationsForCharCodes(charCodes: Uint8Array) {
    return this.hashFns.map(h => h(charCodes) % this.bufferBitSize)
  }

  /**
   * Obtains the hashes for the specified charCodes
   * See "Rabin fingerprint" in https://en.wikipedia.org/wiki/Rabin%E2%80%93Karp_algorithm for more information.
   *
   * @param charCodes An array of the char codes to use for the hash
   * @param lastHashes If specified, it will pass the last hash to the hashing
   * function for a faster computation.  Must be called with lastCharCode.
   * @param lastCharCode if specified, it will pass the last char code
   *  to the hashing function for a faster computation. Must be called with lastHashes.
   */
  private getHashesForCharCodes(
    charCodes: Uint8Array,
    lastHashes?: number[],
    lastCharCode?: number,
  ) {
    return this.hashFns.map((h, i) =>
      h(charCodes, lastHashes ? lastHashes[i] : undefined, lastCharCode),
    )
  }

  /**
   * Adds he specified string to the set
   */
  add(data: string | number[] | Uint8Array) {
    this.getLocationsForCharCodes(asUint8Array(data)).forEach(element =>
      this.setBit(element),
    )
  }

  /**
   * Checks whether an element probably exists in the set, or definitely doesn't.
   * @param str Either a string to check for existance or an array of the string's char codes
   *   The main reason why you'd want to pass in a char code array is because passing a string
   *   will use JS directly to get the char codes which is very inneficient compared to calling
   *   into C++ code to get it and then making the call.
   *
   * Returns true if the element probably exists in the set
   * Returns false if the element definitely does not exist in the set
   */
  exists(data: string | number[] | Uint8Array) {
    return this.getLocationsForCharCodes(asUint8Array(data)).every(element =>
      this.isBitSet(element),
    )
  }

  /**
   * Checks if any substring of length substringLenght probably exists or definitely doesn't
   * If false is returned then no substring of the specified string of the specified lengthis in the bloom filter
   * @param data The substring or char array to check substrings on.
   */
  substringExists(
    bytes: string | Uint8Array | number[],
    substringLength: number,
  ): boolean {
    const data = asUint8Array(bytes)
    let lastHashes: number[] | undefined
    let lastCharCode: number | undefined
    for (let i = 0; i < data.length - substringLength + 1; i++) {
      lastHashes = this.getHashesForCharCodes(
        data.subarray(i, i + substringLength),
        lastHashes,
        lastCharCode,
      )
      if (
        lastHashes
          .map(x => x % this.bufferBitSize)
          .every(element => this.isBitSet(element))
      ) {
        return true
      }
      lastCharCode = data[i]
    }
    return false
  }
}

const asUint8Array = (data: string | number[] | Uint8Array): Uint8Array =>
  ArrayBuffer.isView(data)
    ? data
    : Array.isArray(data)
      ? new Uint8Array(data)
      : toCharCodeArray(data)

type HashFunction = (
  arrayValues: Uint8Array,
  lastHash?: number,
  lastCharCode?: number,
) => number

/**
 * Returns a function that generates a Rabin fingerprint hash function
 * @param p The prime to use as a base for the Rabin fingerprint algorithm
 */
export const simpleHashFn = (p: number) =>
  ((
    arrayValues: Uint8Array,
    lastHash?: number,
    lastCharCode?: number,
  ): number => {
    return lastHash
      ? // See the abracadabra example: https://en.wikipedia.org/wiki/Rabin%E2%80%93Karp_algorithm
        (lastHash - lastCharCode! * Math.pow(p, arrayValues.length - 1)) * p +
          arrayValues.at(-1)!
      : arrayValues.reduce(
          (total, x, i) => total + x * Math.pow(p, arrayValues.length - i - 1),
          0,
        )
  }) satisfies HashFunction

export const toCharCodeArray = (str: string): Uint8Array =>
  // eslint-disable-next-line unicorn/prefer-code-point
  new Uint8Array([...str].map(c => c.charCodeAt(0) as number))

/*
 * Sets the specific bit location
 */
export const setBit = (buffer: Uint8Array, bitLocation: number) =>
  (buffer[Math.trunc(bitLocation / 8)] |= 1 << bitLocation % 8)

/**
 * Returns true if the specified bit location is set
 */
export const isBitSet = (buffer: Uint8Array, bitLocation: number) =>
  !!(buffer[Math.trunc(bitLocation / 8)] & (1 << bitLocation % 8))
