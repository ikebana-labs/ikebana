//! Read-only agreement check. Neither server provides a consensus proof.
use crate::address::lookup;
use anyhow::{ensure, Context, Result};
use bonsai_review::{builder::NU8_HEIGHT, Hash};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tonic::transport::{Channel, ClientTlsConfig, Endpoint};

mod rpc {
    tonic::include_proto!("cash.z.wallet.sdk.rpc");
}
use rpc::{compact_tx_streamer_client::CompactTxStreamerClient, *};

const SERVERS: [&str; 2] = ["https://testnet.fastz.cash", "https://testnet.zec.rocks"];
const ACTIVATION_HASH: &str = "0000192b58c1243a6fc53a41732593296ceee18de4923a0c354697acbad04b6d";
type Client = CompactTxStreamerClient<Channel>;

pub fn now() -> Result<u64> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs())
}
pub fn display(hash: &Hash) -> String {
    let mut h = *hash;
    h.reverse();
    hex::encode(h)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Outpoint {
    pub wire: Hash,
    pub index: u32,
}

impl Outpoint {
    pub fn parse(txid: &str, index: u32) -> Result<Self> {
        let mut wire = [0; 32];
        hex::decode_to_slice(txid, &mut wire)?;
        wire.reverse();
        ensure!(
            wire != [0; 32] && i32::try_from(index).is_ok(),
            "invalid outpoint"
        );
        Ok(Self { wire, index })
    }
    fn matches(&self, txid: &[u8], index: u32) -> bool {
        self.wire == txid && self.index == index
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Snapshot {
    pub point: Outpoint,
    pub commitment: Hash,
    pub tip: u32,
    pub tip_hash: Hash,
    pub mined: u32,
    pub mined_hash: Hash,
    pub value: u64,
}

impl Snapshot {
    // First 76 bytes bind the PCZT. Compare the entire record again before approval.
    pub fn emulator_record(&self) -> Result<String> {
        let value = u32::try_from(self.value).context("input exceeds emulator display range")?;
        let mut data = self.point.wire.to_vec();
        data.extend(self.point.index.to_le_bytes());
        data.extend(value.to_le_bytes());
        data.extend(self.tip.to_le_bytes());
        data.extend(self.commitment);
        data.extend(self.mined.to_le_bytes());
        data.extend(self.mined_hash);
        data.extend(self.tip_hash);
        Ok(hex::encode(data))
    }
}

fn verify_info(i: &Info) -> Result<u32> {
    ensure!(
        i.chain == "test" && i.branch.eq_ignore_ascii_case("42e13092"),
        "wrong network or branch"
    );
    ensure!(
        i.pq_lookup && i.pq_compact,
        "missing PQ lookup or compact support"
    );
    let tip = u32::try_from(i.height)?;
    ensure!(
        (NU8_HEIGHT..500_000_000).contains(&tip) && i.estimated <= i.height + 10,
        "unsupported height or lagging server"
    );
    Ok(tip)
}

fn hash(block: &Block, height: u32) -> Result<Hash> {
    ensure!(block.height == u64::from(height), "wrong block height");
    let h: Hash = block.hash.as_slice().try_into()?;
    ensure!(h != [0; 32], "missing block hash");
    Ok(h)
}

fn check_tip(block: &Block, tip: u32, clock: u64) -> Result<Hash> {
    let time = u64::from(block.time);
    ensure!(
        time <= clock + 300 && time + 3600 >= clock,
        "stale tip or local clock skew"
    );
    hash(block, tip)
}

fn select(coins: Coins, point: Outpoint, address: &str, expected: Hash, tip: u32) -> Result<Coin> {
    let mut matches = coins
        .coins
        .into_iter()
        .filter(|c| c.index >= 0 && point.matches(&c.txid, c.index as u32));
    let coin = matches
        .next()
        .context("outpoint absent from UTXO set (spent, unknown or wrong receiver)")?;
    ensure!(matches.next().is_none(), "ambiguous UTXO");
    let pq = coin.pq.as_ref().context("legacy output")?;
    ensure!(
        coin.script.is_empty()
            && coin.address == address
            && pq.format == 0
            && pq.scheme == 1
            && pq.commitment == expected,
        "UTXO receiver mismatch"
    );
    ensure!(
        (1..=2_100_000_000_000_000).contains(&coin.value),
        "invalid value"
    );
    ensure!(
        (u64::from(NU8_HEIGHT)..=u64::from(tip)).contains(&coin.height),
        "unconfirmed or invalid height"
    );
    Ok(coin)
}

fn confirm(block: &Block, coin: &Coin, expected: Hash) -> Result<Hash> {
    let h = hash(block, u32::try_from(coin.height)?)?;
    let mut txs = block.txs.iter().filter(|t| t.txid == coin.txid);
    let tx = txs.next().context("missing creating transaction")?;
    ensure!(
        txs.next().is_none() && tx.index != 0,
        "ambiguous or coinbase transaction"
    );
    // The shared transparent index is not the position within the PQ-only vector.
    let mut outputs = tx.outputs.iter().filter(|o| o.index == coin.index as u32);
    let out = outputs.next().context("missing creating output")?;
    ensure!(
        outputs.next().is_none()
            && out.format == 0
            && out.scheme == 1
            && out.commitment == expected
            && out.value == coin.value as u64,
        "creating output mismatch"
    );
    Ok(h)
}

fn check_pending(tx: &Tx, point: Outpoint) -> Result<()> {
    for input in &tx.inputs {
        ensure!(input.txid.len() == 32, "invalid mempool prevout");
        ensure!(!point.matches(&input.txid, input.index), "pending spend");
    }
    Ok(())
}

async fn block(c: &mut Client, height: u32) -> Result<Block> {
    Ok(c.get_block(BlockId {
        height: height.into(),
    })
    .await?
    .into_inner())
}

async fn inspect(url: &'static str, point: Outpoint, expected: Hash) -> Result<Snapshot> {
    let channel = Endpoint::from_static(url)
        .tls_config(ClientTlsConfig::new().with_webpki_roots())?
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(10))
        .connect()
        .await?;
    let mut c = Client::new(channel);
    let tip = verify_info(&c.get_lightd_info(Empty {}).await?.into_inner())?;
    let activation = block(&mut c, NU8_HEIGHT).await?;
    ensure!(
        display(&hash(&activation, NU8_HEIGHT)?) == ACTIVATION_HASH,
        "wrong Testnet checkpoint"
    );
    let tip_hash = check_tip(&block(&mut c, tip).await?, tip, now()?)?;
    let address = lookup(expected)?;
    let coins = c
        .get_address_utxos(Query {
            addresses: vec![address.clone()],
            start: NU8_HEIGHT.into(),
        })
        .await?
        .into_inner();
    let coin = select(coins, point, &address, expected, tip)?;
    let mined = u32::try_from(coin.height)?;
    let mined_hash = confirm(&block(&mut c, mined).await?, &coin, expected)?;
    let mut pending = c
        .get_mempool_tx(Pools { pools: vec![5] })
        .await?
        .into_inner();
    while let Some(tx) = pending.message().await? {
        check_pending(&tx, point)?;
    }
    let end = verify_info(&c.get_lightd_info(Empty {}).await?.into_inner())?;
    ensure!(
        tip == end && tip_hash == hash(&block(&mut c, end).await?, end)?,
        "chain tip changed, retry"
    );
    Ok(Snapshot {
        point,
        commitment: expected,
        tip,
        tip_hash,
        mined,
        mined_hash,
        value: coin.value as u64,
    })
}

fn agree(first: Snapshot, second: Snapshot) -> Result<Snapshot> {
    ensure!(
        first == second,
        "Testnet sources disagree, retry after synchronization"
    );
    Ok(first)
}

pub async fn verify(point: Outpoint, expected: Hash) -> Result<Snapshot> {
    let fetch = |url| async move {
        tokio::time::timeout(Duration::from_secs(30), inspect(url, point, expected))
            .await
            .with_context(|| format!("{url} deadline exceeded"))?
            .with_context(|| format!("check failed at {url}"))
    };
    let (a, b) = tokio::join!(fetch(SERVERS[0]), fetch(SERVERS[1]));
    agree(a?, b?)
}

#[cfg(test)]
mod tests {
    use super::*;
    const TIP: u32 = 4_800_000;
    const POINT: Outpoint = Outpoint {
        wire: [5; 32],
        index: 100,
    };
    const KEY: Hash = [7; 32];
    fn coin() -> Coin {
        Coin {
            txid: POINT.wire.to_vec(),
            index: 100,
            script: vec![],
            address: "example".into(),
            height: 4_730_000,
            value: 15500,
            pq: Some(Pq {
                format: 0,
                scheme: 1,
                commitment: KEY.to_vec(),
            }),
        }
    }
    fn block() -> Block {
        Block {
            height: coin().height,
            hash: vec![1; 32],
            time: 5000,
            txs: vec![Tx {
                index: 1,
                txid: coin().txid,
                inputs: vec![],
                outputs: vec![Output {
                    index: 100,
                    format: 0,
                    scheme: 1,
                    value: 15500,
                    commitment: KEY.to_vec(),
                }],
            }],
        }
    }
    #[test]
    fn emulator_snapshot_matches_checked_output() -> Result<()> {
        let pk = hex::decode(
            "59affd5a6017040de78affbbbfbf0fa6e7e348b33d674ce52ac5d1bc5f75a3daf42b8dcaca7763e6",
        )?;
        let expected = bonsai_review::commitment(&pk.try_into().unwrap());
        let address = lookup(expected)?;
        let report = || -> Result<Snapshot> {
            let mut c = coin();
            c.address = address.clone();
            c.pq.as_mut().unwrap().commitment = expected.to_vec();
            let coin = select(Coins { coins: vec![c] }, POINT, &address, expected, TIP)?;
            let mut mined = block();
            mined.txs[0].outputs[0].commitment = expected.to_vec();
            let mined_hash = confirm(&mined, &coin, expected)?;
            check_pending(&Tx::default(), POINT)?;
            Ok(Snapshot {
                point: POINT,
                commitment: expected,
                tip: TIP,
                tip_hash: [3; 32],
                mined: coin.height as u32,
                mined_hash,
                value: coin.value as u64,
            })
        };
        let mut snap = agree(report()?, report()?)?;
        assert_eq!(
            snap.emulator_record()?,
            include_str!("../emulator-input.hex").trim()
        );
        snap.value = u64::from(u32::MAX) + 1;
        assert!(snap.emulator_record().is_err());
        Ok(())
    }

    #[test]
    fn display_txid_reverses_exactly_once() {
        let txid = "2eb05529db9d84762662c0d8b6473b1b0def9569302e447c689c8768c3b4cb8f";
        let p = Outpoint::parse(txid, 0).unwrap();
        assert_eq!(
            p.wire.as_slice(),
            &include_bytes!("../../fixtures/nu8-testnet/candidate.bin")[44..76]
        );
        assert_eq!(display(&p.wire), txid);
        assert!(Outpoint::parse(txid, u32::MAX).is_err());
        assert!(Outpoint::parse(&"00".repeat(32), 0).is_err());
    }
    #[test]
    fn fail_closed_on_unknown_or_inconsistent_utxo() {
        let get = |coins| select(Coins { coins }, POINT, "example", KEY, TIP);
        assert!(get(vec![coin()]).is_ok());
        assert!(get(vec![]).is_err());
        assert!(get(vec![coin(), coin()]).is_err());
        for c in [
            Coin { index: 0, ..coin() },
            Coin {
                txid: vec![9; 32],
                ..coin()
            },
            Coin { pq: None, ..coin() },
            Coin {
                value: -1,
                ..coin()
            },
            Coin {
                height: u64::from(TIP) + 1,
                ..coin()
            },
            Coin {
                script: vec![1],
                ..coin()
            },
            Coin {
                address: "other".into(),
                ..coin()
            },
            Coin {
                pq: Some(Pq {
                    scheme: 2,
                    ..coin().pq.unwrap()
                }),
                ..coin()
            },
        ] {
            assert!(get(vec![c]).is_err());
        }
    }
    #[test]
    fn compare_block_by_shared_index_and_exclude_coinbase() {
        assert!(confirm(&block(), &coin(), KEY).is_ok());
        let mut b = block();
        b.txs[0].index = 0;
        assert!(confirm(&b, &coin(), KEY).is_err());
        for bad in [
            Coin { index: 0, ..coin() },
            Coin {
                value: 15501,
                ..coin()
            },
            Coin {
                height: 1,
                ..coin()
            },
            Coin {
                txid: vec![0; 32],
                ..coin()
            },
        ] {
            assert!(confirm(&block(), &bad, KEY).is_err());
        }
        assert!(confirm(&block(), &coin(), [0; 32]).is_err());
    }
    #[test]
    fn matching_pending_spend_blocks_preparation() {
        let mut t = Tx {
            inputs: vec![Input {
                txid: POINT.wire.to_vec(),
                index: 99,
            }],
            ..Default::default()
        };
        assert!(check_pending(&t, POINT).is_ok());
        t.inputs[0].index = 100;
        assert!(check_pending(&t, POINT).is_err());
    }
    #[test]
    fn network_height_and_fork_checks() {
        let i = Info {
            chain: "test".into(),
            branch: "42e13092".into(),
            height: TIP.into(),
            estimated: TIP.into(),
            pq_lookup: true,
            pq_compact: true,
        };
        assert_eq!(verify_info(&i).unwrap(), TIP);
        for bad in [
            Info {
                chain: "main".into(),
                ..i.clone()
            },
            Info {
                branch: "deadbeef".into(),
                ..i.clone()
            },
            Info {
                estimated: i.height + 11,
                ..i.clone()
            },
            Info {
                pq_compact: false,
                ..i.clone()
            },
            Info {
                pq_lookup: false,
                ..i.clone()
            },
        ] {
            assert!(verify_info(&bad).is_err());
        }
        assert!(check_tip(&block(), 4_730_000, 9000).is_err());
        let snap = || Snapshot {
            point: POINT,
            commitment: KEY,
            tip: TIP,
            tip_hash: [3; 32],
            mined: 4_730_000,
            mined_hash: [2; 32],
            value: 15500,
        };
        assert!(agree(snap(), snap()).is_ok());
        assert!(agree(
            snap(),
            Snapshot {
                tip_hash: [9; 32],
                ..snap()
            }
        )
        .is_err());
        assert!(agree(
            snap(),
            Snapshot {
                mined_hash: [9; 32],
                ..snap()
            }
        )
        .is_err());
        assert!(agree(
            snap(),
            Snapshot {
                value: 15501,
                ..snap()
            }
        )
        .is_err());
    }
}
