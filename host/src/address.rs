use anyhow::{bail, ensure, Context, Result};
use bonsai_review::Hash;
use zcash_address::unified::{
    Address, Container, Encoding, MetadataItem, PqP2shReceiver, PqScheme, Receiver, Revision, Uitem,
};
use zcash_protocol::consensus::NetworkType;

#[derive(Debug)]
pub struct Recipient {
    pub canonical: String,
    pub pq: PqP2shReceiver,
    pub orchard: bool,
    pub expiry_height: Option<u32>,
    pub expiry_time: Option<u64>,
}

impl Recipient {
    pub fn decode(text: &str) -> Result<Self> {
        ensure!(
            text.is_ascii() && text.len() <= 4_194_368,
            "invalid address length or character"
        );
        let (network, revision, ua) = Address::decode(text).context("invalid ZIP 316 address")?;
        ensure!(
            network == NetworkType::Test && revision == Revision::R2,
            "expected Testnet revision 2"
        );
        let canonical = ua.encode(&network);
        ensure!(
            canonical.eq_ignore_ascii_case(text) && canonical.starts_with("tutest1"),
            "noncanonical or shielded-only address"
        );
        let (mut pq, mut orchard, mut expiry_height, mut expiry_time) = (None, false, None, None);
        for item in ua.items_as_parsed() {
            match item {
                Uitem::Data(Receiver::PqP2sh(r)) => {
                    ensure!(pq.replace(*r).is_none(), "duplicate PQ receiver")
                }
                Uitem::Data(Receiver::Orchard(_)) => orchard = true,
                Uitem::Data(Receiver::Unknown { .. }) => (),
                Uitem::Data(_) => bail!("incompatible receiver"),
                Uitem::Metadata(MetadataItem::ExpiryHeight(h)) => expiry_height = Some(*h),
                Uitem::Metadata(MetadataItem::ExpiryTime(t)) => expiry_time = Some(*t),
                Uitem::Metadata(m) => ensure!(
                    !m.typecode().is_must_understand(),
                    "unsupported required metadata"
                ),
            }
        }
        Ok(Self {
            canonical,
            pq: pq.context("missing PQ receiver")?,
            orchard,
            expiry_height,
            expiry_time,
        })
    }

    pub fn select(&self, allow_transparent: bool, tx_expiry: u32, now: u64) -> Result<Hash> {
        ensure!(
            self.pq.scheme() == PqScheme::BONSAI,
            "unsupported PQ scheme"
        );
        ensure!(!self.orchard || allow_transparent,"address also supports Orchard. Use --allow-transparent only for an intentional public payment");
        ensure!(
            self.expiry_height.is_none_or(|h| tx_expiry <= h)
                && self.expiry_time.is_none_or(|t| now <= t),
            "recipient expiry exceeded. Request a fresh address"
        );
        Ok(*self.pq.commitment())
    }
}

pub fn lookup(commitment: Hash) -> Result<String> {
    let receiver = PqP2shReceiver::from_parts(PqScheme::BONSAI, commitment);
    let ua = Address::try_from_items(Revision::R2, vec![Uitem::Data(Receiver::PqP2sh(receiver))])?;
    Ok(ua.encode(&NetworkType::Test))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PUBLIC:&str="tutest1y8elsy3qflrpp3c4vtutjj06tvstlfhug82fuwnmy2df7tpd4xyhhmzzxt4mlptfdylt9hd3da9sn8umscafqjsk";
    // zcash_address 0.15.1, testnet_tu_address_with_typecode_4_roundtrips.
    const MIXED:&str="tutest1zrphze6tmkl60jytvaj5cp088kzlz6t698ey8m5ym9an9d03spemy6pjssejp8485mspu0d8wws84namazud8edmhe55z25hcauuhc4uy5hqew5t5kjq24a2xc5x7w9k93p85ddp0m5d3qxvuagm4td39yn4vgzh";

    #[test]
    fn saved_testnet_receiver() {
        let addr = Recipient::decode(PUBLIC).unwrap();
        let commitment = addr.select(false, 4_800_000, 0).unwrap();
        assert_eq!(
            &commitment,
            &include_bytes!("../../fixtures/nu8-testnet/spent.bin")[8..]
        );
        assert_eq!(lookup(commitment).unwrap(), PUBLIC);
        assert_eq!(
            Recipient::decode(&PUBLIC.to_ascii_uppercase())
                .unwrap()
                .canonical,
            PUBLIC
        );
    }

    #[test]
    fn reject_invalid_encoding_and_other_networks() {
        for bad in [
            PUBLIC[1..].to_owned(),
            PUBLIC.replacen('t', "T", 1),
            PUBLIC.replace("qjsk", "qjsq"),
            format!(" {PUBLIC}"),
            "tutest1demo00000wedgie0000bonsai".into(),
        ] {
            assert!(Recipient::decode(&bad).is_err());
        }
        let (_, _, addr) = Address::decode(PUBLIC).unwrap();
        for network in [NetworkType::Main, NetworkType::Regtest] {
            assert!(Recipient::decode(&addr.encode(&network)).is_err());
        }
    }

    #[test]
    fn require_consent_for_public_receiver() {
        let (_, _, base) = Address::decode(PUBLIC).unwrap();
        let mut items = base.items_as_parsed().to_vec();
        items.push(Uitem::Data(Receiver::Orchard([2; 43])));
        let text = Address::try_from_items(Revision::R2, items)
            .unwrap()
            .encode(&NetworkType::Test);
        let addr = Recipient::decode(&text).unwrap();
        assert!(addr.orchard);
        assert!(addr.select(false, 4_800_000, 0).is_err());
        assert!(addr.select(true, 4_800_000, 0).is_ok());
        assert_ne!(addr.canonical, lookup(*addr.pq.commitment()).unwrap());
    }

    #[test]
    fn expiry_checks_both_fields_and_preserves_metadata() {
        let (_, _, addr) = Address::decode(PUBLIC).unwrap();
        let mut items = addr.items_as_parsed().to_vec();
        items.push(Uitem::Metadata(MetadataItem::ExpiryHeight(4_800_000)));
        items.push(Uitem::Metadata(MetadataItem::ExpiryTime(2_000_000_000)));
        let text = Address::try_from_items(Revision::R2, items)
            .unwrap()
            .encode(&NetworkType::Test);
        let r = Recipient::decode(&text).unwrap();
        assert_eq!(r.canonical, text);
        assert!(r.select(false, 4_800_000, 2_000_000_000).is_ok());
        assert!(r.select(false, 4_800_001, 0).is_err());
        assert!(r.select(false, 4_800_000, 2_000_000_001).is_err());
    }
    #[test]
    fn unknown_scheme_cannot_be_selected() {
        let r = Recipient::decode(MIXED).unwrap();
        assert_eq!(r.pq.scheme().to_u8(), 0);
        assert!(r.select(true, 4_800_000, 0).is_err());
    }
}
