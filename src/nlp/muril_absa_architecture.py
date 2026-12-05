"""
MuRIL Multi-Task ABSA Architecture & Data Contracts (Milestone 4.1).

Model: google/muril-base-cased
Architecture:
- Backbone: 12-layer Transformer with 197k Indic subword vocabulary.
- Task 1: 4-Way Sentiment Classification (POSITIVE, NEGATIVE, NEUTRAL, MIXED).
- Task 2: 5 Aspect Detection Gates (Packaging, Quality/Durability, Performance, Value, Delivery/Authenticity).
- Task 3: Review Integrity & Deception Gate (GENUINE, SUSPICIOUS_MANIPULATION).
"""

from typing import Dict, List, Optional, Tuple, Any
import torch
import torch.nn as nn
from transformers import BertModel, BertConfig

SENTIMENT_CLASSES = ["POSITIVE", "NEGATIVE", "NEUTRAL", "MIXED"]

ASPECT_GATES = [
    "Packaging",
    "Quality/Durability",
    "Performance",
    "Value",
    "Delivery/Authenticity"
]

DECEPTION_CLASSES = ["GENUINE", "SUSPICIOUS_MANIPULATION"]


class MurilMultiTaskABSA(nn.Module):
    """
    PyTorch multi-task classification head mounted on google/muril-base-cased.
    Designed for zero-copy ONNX graph export and CPU INT8 inference.
    """
    def __init__(self, config: Optional[BertConfig] = None, backbone: Optional[BertModel] = None):
        super().__init__()
        if backbone is not None:
            self.bert = backbone
        elif config is not None:
            self.bert = BertModel(config)
        else:
            self.bert = BertModel.from_pretrained("google/muril-base-cased")
            
        hidden_size = self.bert.config.hidden_size  # 768
        self.dropout = nn.Dropout(0.2)
        
        # Head 1: 4-way sentiment classification
        self.sentiment_head = nn.Linear(hidden_size, len(SENTIMENT_CLASSES))
        
        # Head 2: 5 aspect gates (binary presence for each aspect)
        self.aspect_gate_head = nn.Linear(hidden_size, len(ASPECT_GATES))
        
        # Head 3: 2-way review deception detection
        self.deception_head = nn.Linear(hidden_size, len(DECEPTION_CLASSES))
        
        # Initialize head weights with small normal distribution
        nn.init.normal_(self.sentiment_head.weight, std=0.02)
        nn.init.zeros_(self.sentiment_head.bias)
        nn.init.normal_(self.aspect_gate_head.weight, std=0.02)
        nn.init.zeros_(self.aspect_gate_head.bias)
        nn.init.normal_(self.deception_head.weight, std=0.02)
        nn.init.zeros_(self.deception_head.bias)

    def forward(
        self,
        input_ids: torch.Tensor,
        attention_mask: Optional[torch.Tensor] = None,
        token_type_ids: Optional[torch.Tensor] = None,
    ) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        """
        Forward pass producing raw logits for all 3 tasks.
        
        Returns:
            sentiment_logits: [batch_size, 4]
            aspect_gate_logits: [batch_size, 5]
            deception_logits: [batch_size, 2]
        """
        outputs = self.bert(
            input_ids=input_ids,
            attention_mask=attention_mask,
            token_type_ids=token_type_ids,
        )
        
        # Pooler output is [batch_size, 768] (tanh activation over CLS token linear projection)
        pooled_output = outputs.pooler_output
        feat = self.dropout(pooled_output)
        
        sentiment_logits = self.sentiment_head(feat)
        aspect_gate_logits = self.aspect_gate_head(feat)
        deception_logits = self.deception_head(feat)
        
        return sentiment_logits, aspect_gate_logits, deception_logits
