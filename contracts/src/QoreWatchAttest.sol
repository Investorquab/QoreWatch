// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IQorePQC
/// @notice The part of QoreChain's post-quantum precompile (`IQorePQC`, at
///         `0x…0a02`) that QoreWatchAttest uses. `pqcKeyStatus` reports whether an
///         account has registered a post-quantum key on chain, and which algorithm.
/// @dev QoreChain's signature scheme is ML-DSA-87 (FIPS-204), so a registered key is
///      an ML-DSA-87 key. The precompile does not expose the key's proof-of-possession
///      flag; that is enforced by the chain at registration time.
interface IQorePQC {
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey);
}

/// @title QoreWatchAttest
/// @notice Lets an account record, on QoreChain, that it checked its own post-quantum health
///         with QoreWatch: the score it got and a hash of the full report. The account signs
///         the transaction itself (through QoreX, inside an ML-DSA-87 authorised EVM window),
///         so an attestation can only ever be made by the account it is about.
/// @dev Holds no funds, has no owner and nothing to upgrade. Anyone can read any attestation.
///      Before recording, it asks the on-chain PQC precompile whether the sender has a
///      registered post-quantum key, and refuses if not: a stolen classical key alone, with no
///      ML-DSA-87 key behind it, can never record a health attestation.
contract QoreWatchAttest {
    /// @notice QoreChain's PQC key-status precompile. Written in lowercase on purpose: Solidity
    ///         rejects the mixed-case form as a bad EIP-55 checksum.
    address internal constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;

    struct Attestation {
        uint64 time;
        uint64 blockNumber;
        uint16 score;
        bytes32 reportHash;
    }

    /// @notice The latest attestation of each account.
    mapping(address account => Attestation) public latest;
    /// @notice How many times each account has attested.
    mapping(address account => uint256) public count;

    /// @param account The account that attested (always msg.sender).
    /// @param score   The QoreWatch score it reported, 0 to 100.
    /// @param reportHash keccak256 of the canonical QoreWatch report.
    /// @param code    The one-time code from the QoreWatch chat that asked for it (0 if none).
    /// @param time    Block timestamp of the attestation.
    /// @param pqcAlgorithmId The sender's registered post-quantum algorithm, as reported by the
    ///        precompile (recorded for transparency; on QoreChain this is ML-DSA-87).
    event Attested(
        address indexed account, uint16 score, bytes32 reportHash, bytes8 code, uint64 time, uint8 pqcAlgorithmId
    );

    error ScoreOutOfRange(uint16 score);
    error EmptyReport();
    error NoPostQuantumKey(address account);

    function attest(uint16 score, bytes32 reportHash, bytes8 code) external {
        if (score > 100) revert ScoreOutOfRange(score);
        if (reportHash == bytes32(0)) revert EmptyReport();
        // Require a registered post-quantum (ML-DSA-87) key on the sender's account.
        (bool registered, uint8 algorithmId,) = IQorePQC(PQC_KEY_STATUS).pqcKeyStatus(msg.sender);
        if (!registered) revert NoPostQuantumKey(msg.sender);
        Attestation memory a = Attestation({
            time: uint64(block.timestamp), blockNumber: uint64(block.number), score: score, reportHash: reportHash
        });
        latest[msg.sender] = a;
        unchecked {
            count[msg.sender] += 1;
        }
        emit Attested(msg.sender, score, reportHash, code, a.time, algorithmId);
    }

    /// @notice An account's latest attestation, and whether it has one.
    function attestationOf(address account) external view returns (bool exists, Attestation memory a, uint256 total) {
        a = latest[account];
        return (a.time != 0, a, count[account]);
    }
}
