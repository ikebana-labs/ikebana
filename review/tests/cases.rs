use bonsai_review::{check, TestnetCase};
fn decode(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}
fn cases() -> impl Iterator<Item = (TestnetCase, Vec<u8>, Vec<u8>, Vec<u8>)> {
    #[cfg(feature = "dev-label")]
    let vectors = include_str!("../label-vectors.txt");
    #[cfg(not(feature = "dev-label"))]
    let vectors = include_str!("../vectors.txt");
    vectors.lines().enumerate().map(|(i, line)| {
        let mut cols = line.split_whitespace().map(decode);
        let c = TestnetCase {
            prev_txid_wire: [0x22; 32],
            index: 2,
            input: 100000,
            spent_commitment: bonsai_review::commitment(&[0x33; 40]),
            external_zero_pk: [0x33; 40],
            recipient: [0x55; 32],
            amount: if i == 0 { 90000 } else { 50000 },
            fee: 10000,
            expiry: 4800020,
        };
        (
            c,
            cols.next().unwrap(),
            cols.next().unwrap(),
            cols.next().unwrap(),
        )
    })
}
#[test]
fn pinned_oracle() {
    assert_eq!(cases().count(), 2);
    for (c, b, id, d) in cases() {
        let r = check(&b, &c).unwrap();
        assert_eq!(r.txid_wire.as_slice(), id);
        assert_eq!(r.pq_digest.as_slice(), d);
        assert_eq!(
            (r.amount, r.recipient, r.fee, r.change),
            (c.amount, c.recipient, 10000, 90000 - c.amount)
        );
    }
}
#[test]
fn reject_every_single_bit_change_and_truncation() {
    for (c, mut b, _, _) in cases() {
        for i in 0..b.len() {
            assert!(check(&b[..i], &c).is_none());
            for j in 0..8 {
                b[i] ^= 1 << j;
                assert_eq!(check(&b, &c), None, "byte {i} bit {j}");
                b[i] ^= 1 << j;
            }
        }
        b.push(0);
        assert!(check(&b, &c).is_none());
    }
}
#[test]
fn reject_wrong_origin_and_invalid_balance() {
    for (c, b, _, _) in cases() {
        for bad in [
            TestnetCase {
                external_zero_pk: [0x77; 40],
                ..c
            },
            TestnetCase {
                spent_commitment: [0; 32],
                ..c
            },
            TestnetCase { input: 1, ..c },
            TestnetCase {
                input: c.input + 1,
                ..c
            },
            TestnetCase { fee: u64::MAX, ..c },
            TestnetCase {
                amount: u64::MAX,
                ..c
            },
            TestnetCase {
                input: u64::MAX,
                ..c
            },
        ] {
            assert!(check(&b, &bad).is_none());
        }
    }
}

#[test]
fn zip_273_worked_example() {
    let pk =
        decode("c7dafd90b356690c2fc2e5f89bbe5174172acde07a43fca7707acc43382bdc05806b20424cc28f12");
    assert_eq!(
        bonsai_review::commitment(&pk.try_into().unwrap()).as_slice(),
        decode("17dd8d3d7131697cd5ed50ee385fa59086385a1ae1297a4c4f90edd7b0608ac2")
    );
}

#[test]
fn coherent_edits_do_not_override_the_original_intent() {
    let (c, mut b, _, _) = cases().last().unwrap();
    let offset = bonsai_review::LABEL_OUTPUT.len();
    b[85 + offset..93 + offset].copy_from_slice(&49999u64.to_le_bytes());
    b[127 + offset..135 + offset].copy_from_slice(&40001u64.to_le_bytes());
    assert!(check(&b, &c).is_none());
    let revised = TestnetCase { amount: 49999, ..c };
    let r = check(&b, &revised).unwrap();
    assert_ne!(r.pq_digest.as_slice(), cases().last().unwrap().3);
    b[127 + offset..135 + offset].copy_from_slice(&56u64.to_le_bytes());
    assert!(check(
        &b,
        &TestnetCase {
            input: 60055,
            ..revised
        }
    )
    .is_none());
}

use bonsai_review::builder::{build, Chain, Error, Payment, FEE};
const TESTNET: Chain = Chain {
    network: "test",
    branch: 0x42e13092,
    tip: 4_799_900,
};

fn payment(c: TestnetCase) -> Payment {
    Payment {
        prev_txid_wire: c.prev_txid_wire,
        index: c.index,
        input: c.input,
        spent_commitment: c.spent_commitment,
        external_zero_pk: c.external_zero_pk,
        recipient: c.recipient,
        amount: c.amount,
        max_fee: c.fee,
    }
}

#[test]
fn builder_matches_independent_oracle_with_and_without_change() {
    for (c, prefix, id, digest) in cases() {
        let tx = build(TESTNET, payment(c)).unwrap();
        assert_eq!(tx.prefix(), prefix);
        assert_eq!(tx.review().txid_wire.as_slice(), id);
        assert_eq!(tx.review().pq_digest.as_slice(), digest);
        assert_eq!(tx.review().fee, 10_000);
        assert_eq!(tx.review().change, c.input - c.amount - c.fee);
    }
}

#[test]
fn builder_checks_chain_and_expiry_before_encoding() {
    let p = payment(cases().next().unwrap().0);
    for chain in [
        Chain {
            network: "main",
            ..TESTNET
        },
        Chain {
            network: "",
            ..TESTNET
        },
        Chain {
            tip: 4_725_999,
            ..TESTNET
        },
        Chain {
            branch: 0,
            ..TESTNET
        },
    ] {
        assert_eq!(build(chain, p).unwrap_err(), Error::Network);
    }
    for tip in [499_999_880, u32::MAX] {
        assert_eq!(
            build(Chain { tip, ..TESTNET }, p).unwrap_err(),
            Error::Expiry
        );
    }
    let first = build(
        Chain {
            tip: 4_726_000,
            ..TESTNET
        },
        p,
    )
    .unwrap();
    assert_eq!(first.prefix()[12..16], 4_726_120u32.to_le_bytes());
}

#[test]
fn builder_never_donates_small_change_or_spends_the_fee_cap() {
    let p = payment(cases().next().unwrap().0);
    assert_eq!(
        build(
            TESTNET,
            Payment {
                max_fee: FEE - 1,
                ..p
            }
        )
        .unwrap_err(),
        Error::FeeLimit
    );
    for change in 1..57 {
        assert_eq!(
            build(
                TESTNET,
                Payment {
                    input: p.input + change,
                    max_fee: u64::MAX,
                    ..p
                }
            )
            .unwrap_err(),
            Error::DustChange
        );
    }
    let tx = build(
        TESTNET,
        Payment {
            input: FEE + 114,
            amount: 57,
            max_fee: u64::MAX,
            ..p
        },
    )
    .unwrap();
    assert_eq!(tx.review().fee, FEE);
    assert_eq!(tx.review().change, 57);
    let offset = bonsai_review::LABEL_OUTPUT.len();
    assert_eq!(&tx.prefix()[137 + offset..169 + offset], p.spent_commitment);
}

#[test]
fn builder_rejects_bad_outpoints_ownership_amounts_and_self_payments() {
    let p = payment(cases().next().unwrap().0);
    for (bad, err) in [
        (
            Payment {
                prev_txid_wire: [0; 32],
                ..p
            },
            Error::InvalidInput,
        ),
        (
            Payment {
                index: u32::MAX,
                ..p
            },
            Error::InvalidInput,
        ),
        (
            Payment {
                input: u64::MAX,
                ..p
            },
            Error::InvalidInput,
        ),
        (
            Payment {
                external_zero_pk: [9; 40],
                ..p
            },
            Error::WrongKey,
        ),
        (
            Payment {
                spent_commitment: [9; 32],
                ..p
            },
            Error::WrongKey,
        ),
        (
            Payment {
                recipient: p.spent_commitment,
                ..p
            },
            Error::InvalidRecipient,
        ),
        (
            Payment {
                recipient: [0; 32],
                ..p
            },
            Error::InvalidRecipient,
        ),
        (Payment { amount: 56, ..p }, Error::InvalidRecipient),
        (
            Payment {
                input: p.input - 1,
                ..p
            },
            Error::InsufficientFunds,
        ),
        (
            Payment {
                amount: u64::MAX,
                ..p
            },
            Error::InsufficientFunds,
        ),
    ] {
        assert_eq!(build(TESTNET, bad).unwrap_err(), err);
    }
}

#[test]
fn pczt_profile_checks_every_byte_and_the_independent_intent() {
    use bonsai_review::pczt::{check_request, request, LIMIT};
    let fp = [0x11; 32];
    for (c, prefix, id, digest) in cases() {
        let p = payment(c);
        let req = request(TESTNET, p, &fp).unwrap();
        let b = req.bytes();
        assert_eq!(
            b.len(),
            (if c.amount == 90000 { 281 } else { 322 }) + LABEL_PCZT
        );
        let accept = |bytes: &[u8]| check_request(bytes, TESTNET, p, &fp).is_some();
        let u = check_request(b, TESTNET, p, &fp).unwrap();
        assert_eq!(u.prefix(), prefix);
        assert_eq!(u.review().txid_wire.as_slice(), id);
        assert_eq!(u.review().pq_digest.as_slice(), digest);
        for i in 0..b.len() {
            assert!(!accept(&b[..i]));
            for bit in 0..8 {
                let mut bad = b.to_vec();
                bad[i] ^= 1 << bit;
                assert!(!accept(&bad));
            }
        }
        let mut long = b.to_vec();
        long.push(0);
        assert!(!accept(&long));
        long.resize(LIMIT + 1, 0);
        assert!(!accept(&long));
        assert!(check_request(b, TESTNET, p, &[0; 32]).is_none());
        assert!(check_request(
            b,
            TESTNET,
            Payment {
                recipient: [0x88; 32],
                ..p
            },
            &fp
        )
        .is_none());
        assert!(check_request(
            b,
            Chain {
                network: "main",
                ..TESTNET
            },
            p,
            &fp
        )
        .is_none());
    }
}

#[test]
fn pczt_largest_supported_varints_fit_the_static_buffer() {
    let (c, ..) = cases().next().unwrap();
    let p = Payment {
        input: 2_100_000_000_000_000,
        amount: 1_000_000_000_000_000,
        index: u32::MAX - 1,
        ..payment(c)
    };
    let chain = Chain {
        tip: 499_999_879,
        ..TESTNET
    };
    let q = bonsai_review::pczt::request(chain, p, &[0x11; 32]).unwrap();
    assert_eq!(q.bytes().len(), 342 + LABEL_PCZT);
}

const LABEL_PCZT: usize = if cfg!(feature = "dev-label") { 33 } else { 0 };

#[test]
fn reject_other_label_profile() {
    let other = if cfg!(feature = "dev-label") {
        include_str!("../vectors.txt")
    } else {
        include_str!("../label-vectors.txt")
    };
    for ((c, ..), line) in cases().zip(other.lines()) {
        assert!(check(&decode(line.split_whitespace().next().unwrap()), &c).is_none());
    }
}
