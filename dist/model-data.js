globalThis.churnModel = {
  "features": [
    {
      "key": "tenure",
      "label": "Tenure",
      "mean": 32.51331203407881,
      "scale": 24.608029423434594,
      "min": 0.0,
      "max": 72.0,
      "weights": [
        -0.7522581843830909
      ]
    },
    {
      "key": "MonthlyCharges",
      "label": "Monthly charges",
      "mean": 64.91607206247782,
      "scale": 30.125429402062203,
      "min": 18.25,
      "max": 118.65,
      "weights": [
        0.31716526488842095
      ]
    },
    {
      "key": "Contract",
      "label": "Contract type",
      "categories": [
        "Month-to-month",
        "One year",
        "Two year"
      ],
      "means": [
        0.5489882854100107,
        0.2103301384451544,
        0.24068157614483493
      ],
      "weights": [
        0.47969617641555484,
        -0.20859011570560862,
        -0.7485111874685844
      ]
    },
    {
      "key": "PaymentMethod",
      "label": "Payment method",
      "categories": [
        "Electronic check",
        "Mailed check",
        "Bank transfer (automatic)",
        "Credit card (automatic)"
      ],
      "means": [
        0.3313809016684416,
        0.23109691160809373,
        0.22239971600993966,
        0.21512247071352503
      ],
      "weights": [
        0.19741733982026988,
        -0.22782357712506338,
        -0.21981517924626995,
        -0.22718371020757708
      ]
    },
    {
      "key": "InternetService",
      "label": "Internet service",
      "categories": [
        "DSL",
        "Fiber optic",
        "No"
      ],
      "means": [
        0.3423855165069223,
        0.44089456869009586,
        0.2167199148029819
      ],
      "weights": [
        -0.36384473758632724,
        0.16997374054040584,
        -0.28353412971271835
      ]
    },
    {
      "key": "TechSupport",
      "label": "Tech support",
      "categories": [
        "No",
        "Yes",
        "No internet service"
      ],
      "means": [
        0.4923677671281505,
        0.2909123180688676,
        0.2167199148029819
      ],
      "weights": [
        0.11843964579411459,
        -0.3123106428400334,
        -0.28353412971271835
      ]
    },
    {
      "key": "OnlineSecurity",
      "label": "Online security",
      "categories": [
        "No",
        "Yes",
        "No internet service"
      ],
      "means": [
        0.49911253106141285,
        0.28416755413560524,
        0.2167199148029819
      ],
      "weights": [
        0.16255719857123183,
        -0.35642819561715233,
        -0.28353412971271835
      ]
    },
    {
      "key": "PaperlessBilling",
      "label": "Paperless billing",
      "categories": [
        "No",
        "Yes"
      ],
      "means": [
        0.4078807241746539,
        0.5921192758253461
      ],
      "weights": [
        -0.38842486690220557,
        -0.08898025985643432
      ]
    }
  ],
  "intercept": -1.0246470731044701,
  "threshold": 0.5,
  "lowRiskCutoff": 0.3,
  "counts": {
    "total": 7043,
    "train": 5634,
    "test": 1409
  },
  "trainingChurnRate": 0.2653532126375577,
  "metrics": {
    "auc": 0.8399416156449404,
    "accuracy": 0.7920511000709723,
    "precision": 0.6345514950166113,
    "recall": 0.5106951871657754
  }
};
